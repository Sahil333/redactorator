import type { ErrorCode, Refusal, Result } from "../../../api/errors";
import type { AllowancePort, IncomingFile, Session } from "../../../api/facade";
import type { HeldFile, Project } from "../../../model/project";
import { hiddenTextKeys, spreadToAdded, type TextPlace } from "../../../model/spread";
import { READER_TAG } from "../../../pdf-protocol/messages";
import type { Store } from "../../../storage/store";
import { keepClaimed } from "../../claim";
import { chosenDocuments, type Intake } from "../../intake";
import type { PdfClient } from "../../pdf-client/client";
import { writeOriginals, type NewDocument, type Written } from "../../stored/projects";
import type { SessionChange } from "../changes";
import type { SessionView } from "../gate";
import { findPlaces } from "./readings";
import { queuedFiles } from "./remove";

/**
 * What adding documents uses: where the project is kept, intake, the PDF worker's search, the
 * account's allowance, the Session's gate, how changes and files land, and the removals under way.
 */
interface AddHost {
  readonly store: Store;
  readonly folder: string;
  readonly client: Pick<PdfClient, "match">;
  readonly allowance: AllowancePort;
  /** Intake, which gives a file the project holds as removed its old id (T43). */
  intake(files: readonly IncomingFile[], held: readonly HeldFile[]): Promise<Intake>;
  allowed(command: "addDocuments"): Result<SessionView>;
  dispatch(change: SessionChange, ...effects: (() => void)[]): void;
  /** Dispatches a change to the project record, which saves it. */
  change(change: SessionChange): void;
  /** Writes a file through the save queue, or removes it when `content` is undefined. */
  file(path: string, content: string | undefined): void;
  /** Saves now; resolves once every change so far is written: true when all landed. */
  flush(): Promise<boolean>;
  /** Resolves once no removal is under way, whose deletes could meet a removed file's id added again. */
  removals(): Promise<unknown>;
}

type Added = Awaited<ReturnType<Session["documents"]["add"]>>;

const refusals = (files: readonly string[], code: ErrorCode): Refusal[] => files.map((file) => ({ file, error: { code } }));

/**
 * Adding chosen files to the project: intake within the allowance's budget, then the search for
 * the project's hidden values, then writing each file and claiming the written documents, and only
 * then the documents the claim granted join, with those values spread into them; the others are
 * refused with the reason. `settled` resolves once no add is under way.
 */
export function adderOf({ store, folder, client, allowance, intake, allowed, dispatch, change, file, flush, removals }: AddHost): Pick<Session["documents"], "add"> & { settled(): Promise<unknown> } {
  let underWay: Promise<unknown> = Promise.resolve();

  /** Ends the add with nothing added: `refused` are every chosen file it refuses. */
  function failed(refused: readonly Refusal[]): Added {
    dispatch({ type: "addFailed" });
    return { ok: true, value: { added: [], reading: [], refused } };
  }

  /**
   * Clears what a removed document left under each id of `again`, files added again under their old
   * ids, in case a delete of its removal had not landed (T43); false when that could not be saved.
   */
  async function clearHeld(again: readonly NewDocument[]): Promise<boolean> {
    if (again.length === 0) return true;
    await removals();
    for (const { id } of again) for (const path of queuedFiles(folder, id)) file(path, undefined);
    return flush();
  }

  async function run(files: readonly IncomingFile[], from: Project): Promise<Added> {
    const held = from.held ?? [];
    const taken = await intake(files, held);
    const refuseAll = (code: ErrorCode) => failed([...taken.refused, ...refusals(taken.added.map(({ file }) => file), code)]);
    const heldIds = new Set(held.map(({ id }) => id));
    if (!(await clearHeld(taken.added.filter(({ id }) => heldIds.has(id))))) return refuseAll("add-save-failed");
    // Searched before anything is written, so no document joins without the project's hidden values.
    // A document still to be read joins later, with the values as they are then (T5).
    let places: TextPlace[];
    try {
      const joining = taken.added.filter(({ toRead }) => !toRead);
      places = await findPlaces(client, hiddenTextKeys(from), joining.map(({ id, reading }) => ({ id, texts: reading.texts })));
    } catch {
      return refuseAll("add-search-failed");
    }
    let written: Written;
    try {
      written = await writeOriginals(store, { folder, project: from }, taken.added, READER_TAG, keepClaimed(allowance));
    } catch {
      return refuseAll("add-save-failed");
    }
    const { documents } = written;
    const readings = new Map(taken.added.map((each) => [each.id, each.reading]));
    const spread = new Map(spreadToAdded(from, documents.filter(({ ocr }) => ocr === undefined), readings, places).map((document) => [document.id, document]));
    change({ type: "documentsAdded", documents: documents.map((document) => spread.get(document.id) ?? document) });
    const kept = new Set(documents.map(({ id }) => id));
    for (const { id, removed } of taken.added) if (kept.has(id)) dispatch({ type: "documentPrepared", document: id, removed, lost: [] });
    const toRead = documents.filter(({ ocr }) => ocr === "pending").map(({ id }) => id);
    if (toRead.length > 0) dispatch({ type: "ocrQueued", documents: toRead });
    return { ok: true, value: { added: [...kept], reading: toRead, refused: [...taken.refused, ...written.refused] } };
  }

  return {
    add(files) {
      const at = allowed("addDocuments");
      if (!at.ok) return Promise.resolve(at);
      const from = at.value.parts.record.present.project;
      const added = new Promise<Added>((resolve) =>
        dispatch({ type: "addStarted", files: chosenDocuments(files, allowance.budget()) }, () => resolve(run(files, from).catch(() => failed(refusals(files.map(({ name }) => name), "add-save-failed"))))),
      );
      underWay = added;
      return added;
    },
    settled: () => underWay,
  };
}
