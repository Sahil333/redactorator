// What the OCR worker answers (docs/designs/ocr-and-images.md, T13, T37): one open document, one
// message at a time. It decodes and reads a page's pictures, and runs the layer step. Plain
// functions: loading the engine is handed in, so the worker's own file only wires messages here.
import * as mupdf from "mupdf";
import type { Picture } from "../model/document";
import { ocrEngineErrorCodes, type OcrEngineErrorCode, type OcrPageErrorCode } from "../model/errors";
import type { PageIndex } from "../model/geometry";
import type { DocumentId } from "../model/project";
import type { OcrReply, OcrRequest, PageWord, ReadOutcome } from "../ocr-protocol/messages";
import { parseOcrRequest, parsePageWord, parseStamp } from "../ocr-protocol/parse";
import { withPage } from "../pdf/text";
import { layerStep } from "./layer";
import type { EngineWord, OcrEngine } from "./ocrEngine";
import { decodePictures, pictureCache, readToPage, turnOf, wordsOnPage, type Decoded } from "./pictures";

/** An answer to post, with the buffers it hands over. */
export interface Answer {
  readonly reply: OcrReply;
  readonly transfer: ArrayBuffer[];
}

/** The document the worker holds open: its working copy, its pictures by page, and what it read of each picture. */
interface Open {
  readonly document: DocumentId;
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly pdf: mupdf.PDFDocument;
  readonly pictures: readonly (readonly Picture[])[];
  readonly read: ReturnType<typeof pictureCache>;
}

const engineCode = (reason: unknown): OcrEngineErrorCode => ocrEngineErrorCodes.find((code) => code === reason) ?? "engine-load";

/** Whether the engine's word holds what a page's word needs, so nothing it says reaches the core unchecked. */
const isWord = (word: EngineWord) => parsePageWord({ ...word, quad: word.quad }) !== undefined;

const answer = (reply: OcrReply, transfer: ArrayBuffer[] = []): Answer => ({ reply, transfer });

/**
 * The OCR worker's answers, with `loadEngine` loading the engine. A message it cannot read, or one
 * about a document it does not hold open, is a fault: it throws, and the core sees the worker fail.
 * Messages are taken one at a time, in the order they came.
 */
export function ocrHandler(loadEngine: () => Promise<OcrEngine>): (data: unknown) => Promise<Answer | undefined> {
  let open: Open | undefined;
  let engine: OcrEngine | undefined;
  let last: Promise<unknown> = Promise.resolve();

  function close(): void {
    open?.pdf.destroy();
    open = undefined;
  }

  function opened(request: Extract<OcrRequest, { type: "open" }>): Answer {
    close();
    const bytes = new Uint8Array(request.bytes);
    open = { document: request.document, bytes, pdf: new mupdf.PDFDocument(bytes), pictures: request.pictures, read: pictureCache() };
    return answer({ type: "opened", request: request.request });
  }

  async function loaded(request: Extract<OcrRequest, { type: "engine" }>["request"]): Promise<Answer> {
    if (engine === undefined) {
      try {
        const candidate = await loadEngine();
        if (parseStamp(candidate.stamp) === undefined) return answer({ type: "engineFailed", request, code: "engine-load" });
        engine = candidate;
      } catch (reason) {
        return answer({ type: "engineFailed", request, code: engineCode(reason) });
      }
    }
    return answer({ type: "engineReady", request, stamp: engine.stamp });
  }

  /** The engine's words of one listed picture: read once for the document, by its key and turn (T11); or why it gave none. */
  async function pictureWords(from: Open, reader: OcrEngine, page: PageIndex, at: number, decoded: ReadonlyMap<number, Decoded>): Promise<EngineWord[] | OcrPageErrorCode> {
    const picture = from.pictures[page]?.[at];
    if (picture === undefined) return "picture-unreadable";
    const turn = turnOf(picture.place);
    const known = from.read.get(picture, turn);
    if (known !== undefined) return known;
    const pixels = decoded.get(at) ?? "picture-unreadable";
    if (typeof pixels === "string") return pixels;
    const read = await reader.read(pixels, { page, index: at }).catch(() => undefined);
    if (read === undefined || !read.every(isWord)) return "engine-error";
    from.read.set(picture, turn, read);
    return read;
  }

  /** The words of every picture on `page`, in page points, each picture's lines after the one's before; or why the page gave none. */
  async function readPage(from: Open, reader: OcrEngine, page: PageIndex): Promise<{ readonly words: PageWord[]; readonly outcome: ReadOutcome }> {
    const failed = (code: OcrPageErrorCode) => ({ words: [], outcome: { failed: code } });
    const listed = from.pictures[page] ?? [];
    const wanted = new Set(listed.flatMap((picture, at) => (from.read.get(picture, turnOf(picture.place)) === undefined ? [at] : [])));
    const decoded: ReadonlyMap<number, Decoded> = wanted.size === 0 ? new Map() : withPage(from.pdf, page, (loaded) => decodePictures(loaded, listed, wanted));
    const words: PageWord[] = [];
    let lines = 0;
    for (const [at, picture] of listed.entries()) {
      const read = await pictureWords(from, reader, page, at, decoded);
      if (typeof read === "string") return failed(read);
      const onPage = wordsOnPage(read, readToPage(picture, turnOf(picture.place)), lines);
      if (!onPage.every((word) => parsePageWord(word) !== undefined)) return failed("engine-error");
      words.push(...onPage);
      lines += Math.max(-1, ...read.map(({ line }) => line)) + 1;
    }
    return { words, outcome: "read" };
  }

  async function handle(request: OcrRequest): Promise<Answer | undefined> {
    if (request.type === "open") return opened(request);
    if (request.type === "engine") return loaded(request.request);
    if (request.type === "close") {
      if (open?.document === request.document) close();
      return undefined;
    }
    const from = open;
    if (from === undefined || from.document !== request.document) throw new Error("The OCR worker was asked about a document it does not hold open");
    if (request.type === "page") {
      if (engine === undefined) throw new Error("The OCR worker was asked for a page before its engine loaded");
      return answer({ type: "words", request: request.request, ...(await readPage(from, engine, request.page)) });
    }
    const layered = (() => {
      try {
        return layerStep(from.bytes, request.pages);
      } catch {
        return undefined;
      }
    })();
    if (layered === undefined) return answer({ type: "layerFailed", request: request.request });
    const { buffer } = layered.bytes;
    return answer({ type: "layered", request: request.request, bytes: buffer, texts: layered.texts, unplaced: layered.unplaced }, [buffer]);
  }

  return (data) => {
    const request = parseOcrRequest(data);
    if (request === undefined) return Promise.reject(new Error("The OCR worker was sent a message it cannot read"));
    const next = last.then(() => handle(request));
    last = next.catch(() => undefined);
    return next;
  };
}
