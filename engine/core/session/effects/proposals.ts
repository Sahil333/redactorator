// Proposals (docs/designs/phased-workbench.md, section 9): where the project's hidden values stand
// in each document, found in memory as the project opens and again for what changed, and the
// user's answers. The search reads each document's stored reading and asks the PDF worker where
// the text values stand; nothing of it is stored.
import type { Result } from "../../../api/errors";
import type { Session } from "../../../api/facade";
import type { Reading } from "../../../model/document";
import { hideMarks, keepPlaces, standingOf, withoutHidden, type Standing } from "../../../model/proposals";
import { markKey } from "../../../model/marks";
import { everyDocument, joined, type DocumentId, type HiddenValue, type Project } from "../../../model/project";
import { hiddenTextKeys, type TextPlace } from "../../../model/spread";
import type { PdfClient } from "../../pdf-client/client";
import type { SessionChange } from "../changes";
import type { SessionView } from "../gate";
import { settledDocument, settledRows } from "../settled";
import { proposalsIn } from "../slices/proposals";
import { documentReadings, findPlaces, type ReadingSource } from "./readings";

/** What proposals use: the documents' readings, the PDF worker that finds values in them, the Session's state and gate, and how changes land. */
interface ProposalsHost {
  readonly source: ReadingSource & { readonly client: Pick<PdfClient, "match"> };
  view(): SessionView | undefined;
  allowed(command: "answer" | "search", document: DocumentId): Result<SessionView>;
  dispatch(change: SessionChange): void;
  /** Dispatches a change to the project record, which saves it. */
  change(change: SessionChange): void;
  /** The values `keys` were kept visible in the document, by the answer that just changed it, and got no row. */
  onListed(document: DocumentId, keys: readonly string[]): void;
}

const unknownProposal: Result<never> = { ok: false, error: { code: "unknown-proposal" } };
const searchFailed: Result<never> = { ok: false, error: { code: "search-failed" } };
const nothingFound: Standing = new Map();

/** The hidden values of every record of `projects`, each key once, as the last record that has it holds it. */
const valuesOf = (...projects: readonly Project[]): HiddenValue[] => [...new Map(projects.flatMap(({ hidden }) => hidden.map((value) => [value.key, value] as const))).values()];

/**
 * The search and the answers. Each document's search is numbered: one that lands after a later
 * search of the same document started is dropped, so the latest always wins.
 */
export function searcherOf({ source, view, allowed, dispatch, change, onListed }: ProposalsHost) {
  const latest = new Map<DocumentId, number>();
  let searches = 0;

  /** Starts a search of `documents`: its number, which each now holds. */
  function started(documents: readonly DocumentId[]): number {
    const search = ++searches;
    for (const document of documents) latest.set(document, search);
    return search;
  }

  /**
   * Lands what search `search` found, in each document still in the project that no later search
   * took over: where `values` stand in each reading, at `places`; a document with no reading
   * failed.
   */
  function land(search: number, documents: readonly DocumentId[], readings: ReadonlyMap<DocumentId, Reading>, values: readonly HiddenValue[], places: readonly TextPlace[]) {
    const now = view()?.parts.record.present.project;
    const present = new Set(now === undefined ? [] : everyDocument(now).map(({ id }) => id));
    const current = documents.filter((document) => present.has(document) && latest.get(document) === search);
    const found = new Map<DocumentId, Standing>();
    for (const document of current) {
      const reading = readings.get(document);
      if (reading !== undefined) found.set(document, standingOf(document, reading, values, places));
    }
    const failed = current.filter((document) => !found.has(document));
    if (found.size > 0) dispatch({ type: "proposalsSearched", found });
    if (failed.length > 0) dispatch({ type: "proposalsFailed", documents: failed });
    return failed.length === 0;
  }

  /** Searches `ids`, the joined ones of them, for the project's hidden values: whether every one was searched. */
  async function search(ids: readonly DocumentId[]): Promise<boolean> {
    const project = view()?.parts.record.present.project;
    const asked = new Set(ids);
    const documents = project === undefined ? [] : joined(project).filter(({ id }) => asked.has(id));
    if (project === undefined || documents.length === 0) return true;
    const searching = documents.map(({ id }) => id);
    const number = started(searching);
    // With nothing hidden, there is nothing to find, and no reading to read.
    if (project.hidden.length === 0) {
      dispatch({ type: "proposalsSearched", found: new Map(searching.map((id) => [id, nothingFound])) });
      return true;
    }
    dispatch({ type: "proposalsSearching", documents: searching });
    try {
      // Each document's reading on its own: one that can't be read leaves the others checked.
      const each = await Promise.allSettled(documents.map((document) => documentReadings(source, [document])));
      const readings = new Map(each.flatMap((outcome) => (outcome.status === "fulfilled" ? [...outcome.value] : [])));
      const read = [...readings].map(([id, { texts }]) => ({ id, texts }));
      const places = await findPlaces(source.client, hiddenTextKeys(project), read);
      return land(number, searching, readings, valuesOf(project), places);
    } catch {
      return land(number, searching, new Map(), [], []);
    }
  }

  const searchAll = () => {
    const project = view()?.parts.record.present.project;
    if (project !== undefined) void search(joined(project).map(({ id }) => id));
  };

  return {
    /** Searches every joined document. */
    searchAll,
    /**
     * What an approval's own search found, in every joined document of `from`: where the hidden
     * values of `from` and of `to`, the record it would make, stand.
     */
    record(from: Project, to: Project, readings: ReadonlyMap<DocumentId, Reading>, places: readonly TextPlace[]) {
      const documents = joined(from).map(({ id }) => id);
      land(started(documents), documents, readings, valuesOf(from, to), places);
    },
    /**
     * Searches what a change brought: documents added or joined, and every document after an
     * update. A search under way as an update starts found places this build may no longer read,
     * so it is dropped.
     */
    landed(change: SessionChange) {
      const project = view()?.parts.record.present.project;
      if (change.type === "updateStarted" && project !== undefined) started(everyDocument(project).map(({ id }) => id));
      else if (change.type === "documentsAdded") void search(change.documents.filter(({ ocr }) => ocr === undefined).map(({ id }) => id));
      else if (change.type === "documentJoined") void search([change.document]);
      else if (change.type === "updateFinished") searchAll();
    },
    commands: {
      answer(document, keys, answer) {
        const at = allowed("answer", document);
        if (!at.ok) return at;
        const { record, proposals } = at.value.parts;
        const { project } = record.present;
        const found = everyDocument(project).find(({ id }) => id === document);
        const settled = found && settledDocument(at.value.parts, found);
        const open = settled && proposalsIn(project, settled, proposals);
        const values = new Map(open?.values.map((proposal) => [proposal.key, proposal]));
        const unique = [...new Set(keys)];
        const asked = unique.flatMap((key) => values.get(key) ?? []);
        if (found === undefined || settled === undefined || unique.length === 0 || asked.length < unique.length) return unknownProposal;
        // Keep visible says nothing of a merged value that is hidden here already: it is not asked about, and stays hidden.
        const hidden = new Set(settled.marks.map(markKey));
        const answered = answer === "hide" ? asked : asked.map((proposal) => withoutHidden(proposal, hidden));
        const standing = proposals.get(document)?.standing ?? new Map();
        // Kept visible, only a value with a row here, or with a ticked finding, gets places: any other gets no row.
        const rows = new Set([...settled.marks, ...found.visible].map(markKey));
        const listed = answered.map((proposal) => ({ ...proposal, places: proposal.places.filter((target) => rows.has(markKey({ target }))) }));
        // A merge is of marks, so what the reviews have of values that become one row settles first.
        const joining = new Set(answer === "hide" ? answered.flatMap(({ values: merged }) => (merged.length > 1 ? merged.map(({ key }) => key) : [])) : []);
        const base = settledRows(at.value.parts, found, joining);
        // Both answers' places come from the gate (docs/designs/phased-workbench.md, section 1).
        const made = answer === "hide" ? hideMarks(base ?? found, standing, answered) : keepPlaces(found, listed);
        change({ type: "proposalsAnswered", document, answered, answer, marks: made.map((mark) => ({ ...mark, source: "project" as const })), ...(base && { settled: { marks: base.marks, visible: base.visible } }) });
        const kept = answer === "keep" ? answered.flatMap(({ values: asked }) => asked.flatMap(({ key }) => (rows.has(key) ? [] : [key]))) : [...joining];
        onListed(document, kept);
        return { ok: true, value: undefined };
      },
      async search(document) {
        const at = allowed("search", document);
        if (!at.ok) return at;
        return (await search([document])) ? { ok: true, value: undefined } : searchFailed;
      },
    } satisfies Session["proposals"],
  };
}
