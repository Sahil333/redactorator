// What a document would be if its open findings were settled now (docs/designs/phased-workbench.md,
// section 6): its ticked findings among its marks, its unticked ones among its visible places. The
// gate judges approving and the proposals on it, the preview and the approval are made from it, and
// a new run lands it.

import { stages } from "../../model/detection";
import type { PageText } from "../../model/document";
import type { KeyPlaces } from "../../model/match";
import { everyDocument, type DocumentId, type Project, type ProjectDocument } from "../../model/project";
import { askedHere, settle, withSettled, type Settled } from "../../model/settle";
import type { SessionParts } from "./slices";
import type { OpenReviews } from "./slices/findings";

/** What a document's findings settle to, and the document with it. */
interface SettledFindings {
  readonly settled: Settled;
  readonly document: ProjectDocument;
}

type Parts = Pick<SessionParts, "record" | "documents" | "findings">;

/**
 * `document`'s open findings settled on `texts`, its page texts as stored now; undefined when it has
 * none open. With `only`, the rows of those keys alone settle. A stage whose hits no longer read there settles nothing, and is named `unreadable`.
 */
export function settledOn(
  parts: Parts,
  document: ProjectDocument,
  texts: readonly PageText[],
  { project = parts.record.present.project, others, only }: { readonly project?: Project; readonly others?: KeyPlaces; readonly only?: ReadonlySet<string> } = {},
): SettledFindings | undefined {
  const reviews = parts.findings.present.get(document.id);
  if (reviews === undefined) return undefined;
  const open = stages.flatMap((stage) => {
    const review = reviews[stage];
    return review === undefined ? [] : [{ stage, ...review }];
  });
  const { marks, visible, shown, rejected } = document;
  const lost = new Set(parts.documents.get(document.id)?.lost);
  const settled = settle({ texts, stages: open, marks, visible, shown, rejected, lost, asked: askedHere(project, document), ...(others && { others }), ...(only && { only }) });
  return { settled, document: withSettled(document, settled) };
}

// The state is built again on every change of any part, so what a document settles to is worked out
// once for its record, its findings, its lost marks and the project's hidden values.
interface Known {
  readonly reviews: OpenReviews;
  readonly lost: readonly number[] | undefined;
  readonly hidden: Project["hidden"];
  readonly settled: ProjectDocument;
}
const known = new WeakMap<ProjectDocument, Known>();

/**
 * `document` with its open findings settled, on the page texts its reviews were opened with; itself
 * when it has none open. `project`: whose hidden values ask, the open one or one an approval would make.
 */
export function settledDocument(parts: Parts, document: ProjectDocument, project = parts.record.present.project): ProjectDocument {
  const reviews = parts.findings.present.get(document.id);
  const text = stages.flatMap((stage) => reviews?.[stage]?.text ?? [])[0];
  if (reviews === undefined || text === undefined) return document;
  const lost = parts.documents.get(document.id)?.lost;
  const { hidden } = project;
  const last = known.get(document);
  if (last?.reviews === reviews && last.lost === lost && last.hidden === hidden) return last.settled;
  const settled = settledOn(parts, document, text.pages, { project, others: text.others })?.document ?? document;
  known.set(document, { reviews, lost, hidden, settled });
  return settled;
}

/**
 * `document` with the open findings of the values `keys` settled, those alone, on the page texts its reviews were
 * opened with; undefined when its reviews have none of them, or no longer read there.
 */
export function settledRows(parts: Parts, document: ProjectDocument, keys: ReadonlySet<string>): ProjectDocument | undefined {
  const reviews = parts.findings.present.get(document.id);
  const open = stages.flatMap((stage) => reviews?.[stage] ?? []);
  const [one] = open;
  if (one === undefined || !open.some(({ findings }) => findings.some(({ key }) => keys.has(key)))) return undefined;
  const rows = settledOn(parts, document, one.text.pages, { others: one.text.others, only: keys });
  return rows === undefined || rows.settled.unreadable.length > 0 ? undefined : rows.document;
}

/** Document `id` of the project, as `settledDocument` gives it. */
export function settledIn(parts: Parts, id: DocumentId): ProjectDocument | undefined {
  const document = everyDocument(parts.record.present.project).find((each) => each.id === id);
  return document && settledDocument(parts, document);
}
