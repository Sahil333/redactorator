import type { Result } from "../../../api/errors";
import { markKey, type Mark, type MarkTarget } from "../../../model/marks";
import { nextPlaceId, type Places } from "../../../model/places";
import { everyDocument, phaseOf, type DocumentId, type ProjectDocument } from "../../../model/project";
import { keysOfMarks, otherPlaces, spreadHere, type SpreadHere } from "../../../model/spread";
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
  /** What they read as before their edges moved. */
  readonly movedFrom?: string;
}

/**
 * Spreading new marks within their document as soon as they are made (docs/designs/spread-in-
 * document.md): their document's stored reading is read, the PDF worker finds their values in its
 * text, and the other places land as `markSpread`, in the marks' own step of undo, hidden or, where
 * their row reaches only here, left visible. While the gate refuses marks in the document, as during
 * an approval or an update, a spread waits: `landed` tells of each change, and the spread starts
 * again once marks are taken. A spread whose marks no step of the document holds is dropped. One
 * whose reading can't be had or searched says so, as `spreadFailed`, while its marks stand.
 * `settled` resolves once no spread but those waiting is under way. `others` counts, the same way,
 * the other places of a value for the type picker.
 */
export function spreaderOf({ source, view, allowed, dispatch, change }: SpreadHost) {
  const running = new Set<Promise<void>>();
  const waiting: Made[] = [];

  const recordOf = (id: DocumentId) => {
    const record = view()?.parts.record;
    const document = record && everyDocument(record.present.project).find((each) => each.id === id);
    if (record === undefined || document === undefined) return undefined;
    const { past, future } = stepsOf(record, id);
    return { document, steps: [document, ...[...past, ...future].map(({ snapshot }) => snapshot)] };
  };
  // By target, not id: an undone mark's id is given again, and a mark placed again has a new target.
  const holds = ({ marks, visible }: Places, made: Made) => [...marks, ...visible].some(({ target }) => made.marks.some((mark) => mark.target === target));

  /** The document's record while a step holds the marks and the gate takes marks; a spread refused for now waits. */
  function ready(made: Made) {
    const record = recordOf(made.document);
    if (record === undefined || !record.steps.some((places) => holds(places, made))) return undefined;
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
    const firstId = Math.max(...now.steps.map(nextPlaceId));
    const found: SpreadHere = { document: id, made: made.marks.map(({ target }) => target), reading, places, firstId, ...(made.movedFrom !== undefined && { movedFrom: made.movedFrom }) };
    if (now.steps.some((places) => spreadHere(places, found) !== undefined)) change({ type: "markSpread", ...found });
  }

  // Not through the gate: a reading that can't be had starts an update, which the gate refuses marks for.
  function failed(made: Made) {
    const document = recordOf(made.document)?.document;
    if (document !== undefined && phaseOf(document) !== "approved" && holds(document, made)) dispatch({ type: "spreadFailed" });
  }

  function start(made: Made) {
    const run = spread(made)
      .catch(() => failed(made))
      .finally(() => running.delete(run));
    running.add(run);
  }

  return {
    /** Spreads the new marks `marks` of `document`, their other places hidden, or left visible where their row reaches only here; `movedFrom`: what they read as before their edges moved, whose other places follow. */
    spread: (document: DocumentId, marks: readonly Mark[], movedFrom?: string) => start({ document, marks, ...(movedFrom !== undefined && { movedFrom }) }),
    /**
     * How many other places of the value at `target` `document` has; undefined when its reading
     * can't be had or searched. A question only: a reading missing here starts no update, which
     * would refuse the mark being typed; the spread after it does.
     */
    async others(document: ProjectDocument, target: MarkTarget): Promise<number | undefined> {
      const asking = { ...source, unavailable: () => undefined };
      const reading = (await documentReadings(asking, [document]).catch(() => undefined))?.get(document.id);
      if (reading === undefined) return undefined;
      const key = target.kind === "text" ? markKey({ target }) : undefined;
      const keys = key === undefined ? [] : [key];
      const places = await findPlaces(source.client, keys, [{ id: document.id, texts: reading.texts }]).catch(() => undefined);
      return places && otherPlaces(target, reading, places);
    },
    landed() {
      for (const made of waiting.splice(0)) start(made);
    },
    async settled() {
      while (running.size > 0) await Promise.all(running);
    },
  };
}
