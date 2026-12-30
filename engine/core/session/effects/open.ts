import type { Result } from "../../../api/errors";
import type { Session } from "../../../api/facade";
import type { DocumentHandle } from "../../../api/state";
import type { PageText } from "../../../model/document";
import type { PageIndex } from "../../../model/geometry";
import { joined, type DocumentId, type ProjectDocument } from "../../../model/project";
import { READER_TAG } from "../../../pdf-protocol/messages";
import type { PdfClient } from "../../pdf-client/client";
import { findOriginal, readWorking } from "../../stored/projects";
import { readAgain, sheetHandle, sheetOn } from "../../textDocument";
import type { SessionChange } from "../changes";
import type { SessionView } from "../gate";
import { validOutput } from "../selectors";
import { imagesOf, storedTexts, type ReadingSource } from "./readings";

/** What the open document's commands use: the Session's state and gate, its project's store, and the PDF worker. */
interface ViewerHost {
  readonly source: ReadingSource & { readonly client: PdfClient };
  view(): SessionView | undefined;
  allowed(command: "open" | "query", document?: DocumentId): Result<SessionView>;
  dispatch(change: SessionChange): void;
}

export const staleHandle: Result<never> = { ok: false, error: { code: "stale-handle" } };

const busyUpdating: Result<never> = { ok: false, error: { code: "busy-updating" } };

/**
 * The open document: opening its working copy in the PDF worker, or a text from its stored page text, and its pages' images and text.
 * Each page's text is fetched once while its document is open, and kept in the state for
 * `marks.add`. The user's own file is never opened: a document whose working copy is missing is
 * prepared again first.
 */
export function viewerOf({ source, view, allowed, dispatch }: ViewerHost): Session["viewer"] {
  const { store, folder, client } = source;
  // Each open is numbered, so one overtaken by a newer open never lands.
  let latest = 0;
  let texts = new Map<PageIndex, Promise<Result<PageText>>>();
  /** The page text of the open document when it is a text, which the PDF worker has no part in. */
  let sheet: PageText | undefined;
  const isOpen = (handle: DocumentHandle) => view()?.parts.viewer.handle === handle;
  const isLatest = (asked: number) => asked === latest && view() !== undefined;

  async function fetchText(handle: DocumentHandle, page: PageIndex): Promise<Result<PageText>> {
    const text = sheet ?? (await client.text(page));
    if ("code" in text) return { ok: false, error: text };
    dispatch({ type: "pageTextLoaded", handle, page, text });
    return isOpen(handle) ? { ok: true, value: text } : staleHandle;
  }

  /**
   * Opens a text document from its stored page text, and has the PDF worker's client let go of the one opened before, so
   * that a call that should not have reached it is refused. A page text that is not what the working copy reads as is made
   * again, as a missing one is.
   */
  function openText(document: DocumentId, bytes: Uint8Array, text: PageText | undefined): Result<DocumentHandle> {
    const handle = text && readAgain(bytes, text) && sheetHandle(document, text);
    if (handle === undefined) {
      source.unavailable();
      return busyUpdating;
    }
    client.close();
    sheet = text;
    return { ok: true, value: handle };
  }

  /** Opens the working copy `bytes` of `document`, whose stored page texts are `texts`, in the PDF worker, or as a text. */
  async function openCopy({ id: document, format }: Pick<ProjectDocument, "id" | "format">, bytes: Uint8Array, texts: readonly PageText[]): Promise<Result<DocumentHandle>> {
    if (format === "text") return openText(document, bytes, texts[0]);
    const model = await client.open(bytes, texts.map((text) => text.ocrWords ?? []));
    return "code" in model ? { ok: false, error: model } : { ok: true, value: { document, pages: model.pages } };
  }

  return {
    async open(document) {
      const at = allowed("open", document);
      if (!at.ok) return at;
      const asked = ++latest;
      texts = new Map();
      sheet = undefined;
      const record = joined(at.value.parts.record.present.project).find(({ id }) => id === document);
      dispatch({ type: "opening", document });
      if (record === undefined) return staleHandle;
      const failed = source.failed(document);
      let bytes: Uint8Array<ArrayBuffer> | undefined;
      let original: boolean;
      try {
        bytes = failed ? undefined : await readWorking(store, folder, READER_TAG, record);
        original = bytes !== undefined || (await findOriginal(store, folder, record)) !== undefined;
      } catch {
        original = false;
      }
      if (!original) return { ok: false, error: { code: "original-missing", data: { file: record.file } } };
      // Its stale copy is never opened: one that could not be prepared again stays shut.
      if (failed) return { ok: false, error: { code: "prepare-failed" } };
      if (bytes === undefined) {
        source.unavailable();
        return busyUpdating;
      }
      if (!isLatest(asked)) return staleHandle;
      // Where our OCR layer's words are, which only the stored page text says (T23). Without them
      // the layer could not be taken out at export, so a document whose text cannot be read stays shut.
      const stored = await storedTexts(source, record);
      if (!stored.ok) {
        // Its page texts are made again, as a missing working copy is.
        if (stored.error.code === "busy-updating") source.unavailable();
        return stored;
      }
      if (!isLatest(asked)) return staleHandle;
      const made = await openCopy(record, bytes, stored.value);
      if (!made.ok) return made;
      if (!isLatest(asked)) return staleHandle;
      dispatch({ type: "opened", handle: made.value });
      return made;
    },
    async render(handle, from, page, scale) {
      const at = allowed("query");
      if (!at.ok) return at;
      // The output is the preview while it is valid, or a version's kept file on show.
      const drawn = (of: SessionView) => validOutput(of) ?? of.parts.shownVersion;
      const output = drawn(at.value);
      if (from === "output" && output === undefined) return staleHandle;
      // Once the output is out of date, its pages are no longer drawn, and late ones are dropped.
      const current = () => {
        const now = view();
        return now?.parts.viewer.handle === handle && (from === "original" || (now !== undefined && drawn(now) === output));
      };
      if (!current()) return staleHandle;
      const pixels = await client.render(from, page, scale);
      if ("code" in pixels) return { ok: false, error: pixels };
      return current() ? { ok: true, value: pixels } : staleHandle;
    },
    pageText(handle, page) {
      const at = allowed("query");
      if (!at.ok) return Promise.resolve(at);
      if (!isOpen(handle)) return Promise.resolve(staleHandle);
      const asked = texts.get(page) ?? fetchText(handle, page);
      texts.set(page, asked);
      return asked;
    },
    cleanedSheet: sheetOn,
    async images(document) {
      const at = allowed("query", document);
      if (!at.ok) return at;
      const record = joined(at.value.parts.record.present.project).find(({ id }) => id === document);
      try {
        return { ok: true, value: record && (await imagesOf(source, record)) };
      } catch {
        // Unread, the images are only not shown as such; spreading reads them again.
        return { ok: true, value: undefined };
      }
    },
  };
}
