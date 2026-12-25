import type { Result } from "../../../api/errors";
import { nextId, type Mark } from "../../../model/marks";
import { everyDocument, phaseOf, type DocumentId } from "../../../model/project";
import { keysOfMarks, spreadHere, type SpreadHere } from "../../../model/spread";
import type { PdfClient } from "../../pdf-client/client";
import type { SessionChange } from "../changes";
import type { SessionView } from "../gate";
import { stepsOf } from "../slices/history";
import { documentReadings, findPlaces, type ReadingSource } from "./readings";

/** What a spread within a document uses: its reading, the PDF worker that finds its values, the Session's state and gate, and how its changes land. */
interface SpreadHost {
  readonly source: ReadingSource & { readonly client: Pick<PdfClient, "match"> };
  view(): SessionView | undefined;
  allowed(command: "add", document: DocumentId): Result<SessionView>;
  dispatch(change: SessionChange): void;
  /** Dispatches a change to the project record, which saves it. */
  change(change: SessionChange): void;
}

/** New marks of one step, as they were made in `document`. */
interface Made {
  readonly document: DocumentId;
  readonly marks: readonly Mark[];
}

/**
 * Spreading new marks within their document as soon as they are made (docs/designs/spread-in-
 * document.md): their document's stored reading is read, the PDF worker finds their values in its
 * text, and the other places land as `markSpread`, in the marks' own step of undo. While the gate
 * refuses marks in the document, as during an approval or an update, a spread waits: `landed`
 * tells of each change, and the spread starts again once marks are taken. A spread whose marks no
 * step of the document holds is dropped. One whose reading can't be had or searched says so, as
 * `spreadFailed`, while its marks stand. `settled` resolves once no spread but those waiting is
 * under way.
 */
export function spreaderOf({ source, view, allowed, dispatch, change }: SpreadHost) {
  const running = new Set<Promise<void>>();
  const waiting: Made[] = [];

  const recordOf = (id: DocumentId) => {
    const record = view()?.parts.record;
    const document = record && everyDocument(record.present.project).find((each) => each.id === id);
    if (record === undefined || document === undefined) return undefined;
    const { past, future } = stepsOf(record, id);
    return { document, steps: [document.marks, ...[...past, ...future].map(({ snapshot }) => snapshot.marks)] };
  };
  // By target, not id: an undone mark's id is given again, and a mark placed again has a new target.
  const holds = (marks: readonly Mark[], made: Made) => marks.some(({ target }) => made.marks.some((mark) => mark.target === target));

  /** The document's record while a step holds the marks and the gate takes marks; a spread refused for now waits. */
  function ready(made: Made) {
    const record = recordOf(made.document);
    if (record === undefined || !record.steps.some((marks) => holds(marks, made))) return undefined;
    if (allowed("add", made.document).ok) return record;
    waiting.push(made);
    return undefined;
  }

  async function spread(made: Made): Promise<void> {
    const before = ready(made);
    if (before === undefined) return;
    const id = made.document;
    const reading = (await documentReadings(source, [before.document])).get(id);
    if (reading === undefined) return failed(made);
    const places = await findPlaces(source.client, keysOfMarks(made.marks), [{ id, texts: reading.texts }]);
    const now = ready(made);
    if (now === undefined) return;
    const found: SpreadHere = { document: id, made: made.marks.map(({ target }) => target), reading, places, firstId: nextId(now.steps.flat()) };
    if (now.steps.some((marks) => spreadHere(marks, found) !== undefined)) change({ type: "markSpread", ...found });
  }

  // Not through the gate: a reading that can't be had starts an update, which the gate refuses marks for.
  function failed(made: Made) {
    const document = recordOf(made.document)?.document;
    if (document !== undefined && phaseOf(document) !== "approved" && holds(document.marks, made)) dispatch({ type: "spreadFailed" });
  }

  function start(made: Made) {
    const run = spread(made)
      .catch(() => failed(made))
      .finally(() => running.delete(run));
    running.add(run);
  }

  return {
    /** Spreads the new marks `marks` of `document`. */
    spread: (document: DocumentId, marks: readonly Mark[]) => start({ document, marks }),
    landed() {
      for (const made of waiting.splice(0)) start(made);
    },
    async settled() {
      while (running.size > 0) await Promise.all(running);
    },
  };
}
