// A document's versions (docs/designs/phased-workbench.md, sections 1, 7 and 8): the number the
// next one takes, what changed since its draft began, what `version.json` holds, and the record once
// an approval lands. Pure functions over the project.
import type { CheckReport } from "./check";
import type { Appearance, PageModel, PageText, ReaderTag, RemovalKind } from "./document";
import type { PageIndex } from "./geometry";
import { coveredBox, type Mark } from "./marks";
import { kept } from "./match";
import { valueName, type OneValue } from "./oneValues";
import { hidingRows } from "./rows";
import { everyDocument, type DocumentId, type Project, type ProjectDocument, type Run, type Version } from "./project";

/** The number `document`'s next version takes: one past its last, or past the last one it had before it was removed and added again. */
export const nextNumber = ({ versions, lastVersion }: Pick<ProjectDocument, "versions" | "lastVersion">): number => (versions.at(-1)?.number ?? lastVersion ?? 0) + 1;

/**
 * What an approval changes, by value, as its dialog counts it: for a first version, the values it
 * hides; otherwise the values with a letter newly hidden since the draft began, in places the approval
 * adds too, and those with one no longer hidden.
 */
export interface Changes {
  readonly first: boolean;
  readonly hidden: number;
  readonly shown: number;
}

type Lists = Pick<ProjectDocument, "marks" | "oneValues">;

/** How many values the rows `rows` are, those of a one value merge one. */
const valuesOf = (rows: Iterable<string>, { oneValues }: Pick<Lists, "oneValues">): number => new Set([...rows].map((row) => valueName(oneValues, row))).size;

/** How many values of a document hide a place. */
export const hidingValues = (lists: Lists): number => valuesOf(hidingRows(lists.marks).keys(), lists);

/**
 * How many values of `rows` hide something that `other` leaves readable: a letter or digit under none of its marks, or a
 * drawn box it does not cover. `isLetter` tells of the characters of a page.
 */
function hiddenOnlyBy(rows: Lists, other: Lists, isLetter: (page: PageIndex, at: number) => boolean): number {
  const under = Map.groupBy(other.marks.flatMap(({ target }) => (target.kind === "text" ? target.pieces : [])), ({ page }) => page);
  const isNew = ({ target }: Mark): boolean => {
    if (target.kind === "box") return !coveredBox(other.marks, target.page, target.box);
    return target.pieces.some(({ page, start, end }) => {
      for (let at = start; at < end; at++) if (isLetter(page, at) && !under.get(page)?.some((piece) => piece.start <= at && at < piece.end)) return true;
      return false;
    });
  };
  return valuesOf([...hidingRows(rows.marks)].flatMap(([row, marks]) => (marks.some(isNew) ? [row] : [])), rows);
}

/**
 * The changes from `start`, what the draft began with, to `now`, what the approval makes of it. It
 * counts what can be read, not rows, so a merge of values alone, or taking it apart, changes nothing
 * (docs/designs/phased-workbench.md, section 7). `texts`: the document's pages.
 */
export function changesSince(start: Lists, now: Lists, texts: readonly PageText[], first: boolean): Changes {
  if (first) return { first, hidden: hidingValues(now), shown: 0 };
  const isLetter = (page: PageIndex, at: number) => kept(texts[page]?.chars[at]?.c ?? "");
  return { first, hidden: hiddenOnlyBy(now, start, isLetter), shown: hiddenOnlyBy(start, now, isLetter) };
}

/** A run of a version's history, with the number of the version whose draft it ran in. */
export type VersionRun = Run & { readonly version: number };

/**
 * What `version.json` holds, written once as the version is approved: its marks and visible places,
 * what it was written with, the pages' sizes, and the report's facts.
 */
export interface VersionFacts {
  readonly number: number;
  /** An ISO time. */
  readonly approved: string;
  readonly reader: ReaderTag;
  readonly build: string;
  readonly appearance: Appearance;
  readonly pages: readonly Pick<PageModel, "width" | "height">[];
  readonly marks: readonly Mark[];
  readonly visible: readonly Mark[];
  readonly shown: readonly string[];
  /** The rows a one value merge shows as one, which its pseudonymised file writes with one stand-in. */
  readonly oneValues: readonly OneValue[];
  readonly removed: readonly RemovalKind[];
  readonly warnings: CheckReport;
  /** This version's runs and every earlier version's. */
  readonly runs: readonly VersionRun[];
  /** Pages with pictures that were not read. */
  readonly notRead: readonly PageIndex[];
}

/**
 * The project once `planned`, the approved document as the plan made it, lands as `version`, on
 * the record as it is now: that document has the version and no draft, and the hidden values are the
 * plan's. Every other document stays as it is now, so a run that ended on one meanwhile keeps what
 * it recorded. Undefined when the document or the hidden values changed since the plan was made
 * from `from`.
 */
export function withVersion(current: Project, from: Project, planned: ProjectDocument, hidden: Project["hidden"], version: Version): Project | undefined {
  const was = everyDocument(from).find(({ id }) => id === planned.id);
  const now = everyDocument(current).find(({ id }) => id === planned.id);
  if (was === undefined || now !== was || current.hidden !== from.hidden) return undefined;
  const { draft: _draft, lastVersion: _handed, ...approved } = planned;
  const documents = everyDocument(current).map((document) => (document.id === planned.id ? { ...approved, versions: [...planned.versions, version] } : document));
  return { ...current, documents, hidden };
}

/** Whether the record `project` names `folder` as a version of `document`: an approval whose write failed may have landed. */
export const namesVersion = (project: Project, document: DocumentId, folder: string): boolean =>
  everyDocument(project).some(({ id, versions }) => id === document && versions.some((version) => version.folder === folder));
