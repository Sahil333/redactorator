// A document's versions (docs/designs/phased-workbench.md, sections 1, 7 and 8): the number the
// next one takes, what changed since its draft began, what `version.json` holds, and the record once
// an approval lands. Pure functions over the project.
import type { CheckReport } from "./check";
import type { Appearance, PageModel, ReaderTag, RemovalKind } from "./document";
import type { PageIndex } from "./geometry";
import { itemKey, type Mark } from "./marks";
import { everyDocument, type DocumentId, type HiddenValue, type Project, type ProjectDocument, type Run, type Version } from "./project";

/** The number `document`'s next version takes: one past its last, or past the last one it had before it was removed and added again. */
export const nextNumber = ({ versions, lastVersion }: Pick<ProjectDocument, "versions" | "lastVersion">): number => (versions.at(-1)?.number ?? lastVersion ?? 0) + 1;

/**
 * What an approval changes, by value, as its dialog counts it: for a first version, the values it
 * hides; otherwise the values newly hidden since the draft began, a value whose places the approval
 * adds among them, and those no longer hidden.
 */
export interface Changes {
  readonly first: boolean;
  readonly hidden: number;
  readonly shown: number;
}

/** The changes from `start`, the marks the draft began with, to `marks`; `added`, the marks the approval adds where the same values stand. */
export function changesSince(start: readonly Mark[], marks: readonly Mark[], added: readonly Mark[], first: boolean): Changes {
  const now = new Set(marks.map(itemKey));
  if (first) return { first, hidden: now.size, shown: 0 };
  const then = new Set(start.map(itemKey));
  const newly = new Set([...[...now].filter((key) => !then.has(key)), ...added.map(itemKey)]);
  return { first, hidden: newly.size, shown: [...then].filter((key) => !now.has(key)).length };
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
export function withVersion(current: Project, from: Project, planned: ProjectDocument, hidden: readonly HiddenValue[], version: Version): Project | undefined {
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
