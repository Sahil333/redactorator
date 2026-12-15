import { readFileSync } from "node:fs";
import * as mupdf from "mupdf";
import { describe, expect, test } from "vitest";
import type { Picture } from "../model/document";
import { isPageIndex } from "../model/geometry";
import { isDocumentId } from "../model/project";
import type { OcrReply } from "../ocr-protocol/messages";
import { drawnPictures } from "../pdf/images";
import { ocrHandler } from "./handler";
import { load, type EngineWord, type OcrEngine } from "./ocrEngine";

const document = "doc-1";
if (!isDocumentId(document)) throw new Error("No id");
const stamp = { engine: "fake", detector: "", recognizer: "", maxSide: 3300 };

/** A two-page working copy whose pages draw one picture, the same object, over the whole page. */
function sharedPicture(): { readonly bytes: Uint8Array<ArrayBuffer>; readonly pictures: Picture[][] } {
  const made = new mupdf.PDFDocument();
  const pixmap = new mupdf.Pixmap(mupdf.ColorSpace.DeviceGray, [0, 0, 100, 120], false);
  pixmap.clear(255);
  const image = made.addImage(new mupdf.Image(pixmap));
  for (let page = 0; page < 2; page++) {
    const resources = made.newDictionary();
    resources.put("XObject", made.newDictionary());
    resources.get("XObject").put("Im0", image);
    made.insertPage(-1, made.addPage([0, 0, 600, 720], 0, resources, "q 600 0 0 720 0 0 cm /Im0 Do Q"));
  }
  const bytes = made.saveToBuffer("compress").asUint8Array().slice();
  made.destroy();
  const opened = new mupdf.PDFDocument(bytes);
  const pictures = [0, 1].map((index) => {
    if (!isPageIndex(index)) throw new Error("No page");
    const page = opened.loadPage(index);
    const found = drawnPictures(page, index);
    page.destroy();
    return found;
  });
  opened.destroy();
  return { bytes, pictures };
}

const word = (text: string, x: number, line = 0): EngineWord => ({
  text,
  quad: [
    [x, 10],
    [x + 20, 10],
    [x + 20, 22],
    [x, 22],
  ],
  line,
  score: 0.9,
});

/** A fake engine that answers each picture's words from `words`, and counts its reads. */
function fakeEngine(read: OcrEngine["read"]): { readonly engine: OcrEngine; readonly reads: () => number } {
  let reads = 0;
  return {
    engine: {
      stamp,
      read: (...args) => {
        reads++;
        return read(...args);
      },
    },
    reads: () => reads,
  };
}

const reply = async (handle: ReturnType<typeof ocrHandler>, data: unknown): Promise<OcrReply | undefined> => (await handle(data))?.reply;

describe("ocrHandler", () => {
  test("reads a picture drawn on two pages once, and gives each page its words in page points", async () => {
    const { bytes, pictures } = sharedPicture();
    const fake = fakeEngine(async () => [word("Claim", 10), word("form", 40), word("Total", 10, 1)]);
    const handle = ocrHandler(async () => fake.engine);
    expect(await reply(handle, { type: "open", request: 1, document, bytes: bytes.slice().buffer, pictures })).toEqual({ type: "opened", request: 1 });
    expect(await reply(handle, { type: "engine", request: 2 })).toEqual({ type: "engineReady", request: 2, stamp });
    const first = await reply(handle, { type: "page", request: 3, document, page: 0 });
    const second = await reply(handle, { type: "page", request: 4, document, page: 1 });
    expect(fake.reads()).toBe(1);
    if (first?.type !== "words" || second?.type !== "words") throw new Error("No words");
    expect(first.outcome).toBe("read");
    expect(second.words).toEqual(first.words);
    // The picture is 100 by 120 pixels over a 600 by 720 point page: six points a pixel.
    expect(first.words[0]?.quad[0]).toEqual([60, 60]);
    expect(first.words.map(({ text, line }) => [text, line])).toEqual([
      ["Claim", 0],
      ["form", 0],
      ["Total", 1],
    ]);
  });

  test("gives a page the engine fails on no words, and its code", async () => {
    const { bytes, pictures } = sharedPicture();
    const handle = ocrHandler(async () => fakeEngine(() => Promise.reject(new Error("broken"))).engine);
    await handle({ type: "open", request: 1, document, bytes: bytes.buffer, pictures });
    await handle({ type: "engine", request: 2 });
    expect(await reply(handle, { type: "page", request: 3, document, page: 0 })).toEqual({ type: "words", request: 3, words: [], outcome: { failed: "engine-error" } });
  });

  test("refuses the engine's words when one is not a word a page can hold", async () => {
    const { bytes, pictures } = sharedPicture();
    const handle = ocrHandler(async () => fakeEngine(async () => [{ ...word("", 10) }]).engine);
    await handle({ type: "open", request: 1, document, bytes: bytes.buffer, pictures });
    await handle({ type: "engine", request: 2 });
    expect(await reply(handle, { type: "page", request: 3, document, page: 0 })).toMatchObject({ outcome: { failed: "engine-error" } });
  });

  test("answers a page with no pictures as read, with no words", async () => {
    const { bytes } = sharedPicture();
    const handle = ocrHandler(async () => fakeEngine(async () => []).engine);
    await handle({ type: "open", request: 1, document, bytes: bytes.buffer, pictures: [[], []] });
    await handle({ type: "engine", request: 2 });
    expect(await reply(handle, { type: "page", request: 3, document, page: 1 })).toEqual({ type: "words", request: 3, words: [], outcome: "read" });
  });

  test("tells why the engine could not load: missing, as the build ships it, its own code, or any other failure as a load", async () => {
    expect(await reply(ocrHandler(load), { type: "engine", request: 1 })).toEqual({ type: "engineFailed", request: 1, code: "engine-missing" });
    expect(await reply(ocrHandler(() => Promise.reject("self-test")), { type: "engine", request: 1 })).toEqual({ type: "engineFailed", request: 1, code: "self-test" });
    expect(await reply(ocrHandler(() => Promise.reject(new Error("no memory"))), { type: "engine", request: 1 })).toEqual({ type: "engineFailed", request: 1, code: "engine-load" });
    const broken = ocrHandler(async () => ({ ...fakeEngine(async () => []).engine, stamp: { ...stamp, engine: "" } }));
    expect(await reply(broken, { type: "engine", request: 1 })).toEqual({ type: "engineFailed", request: 1, code: "engine-load" });
  });

  test("loads the engine once, and answers again with its stamp", async () => {
    let loads = 0;
    const handle = ocrHandler(async () => {
      loads++;
      return fakeEngine(async () => []).engine;
    });
    await handle({ type: "engine", request: 1 });
    expect(await reply(handle, { type: "engine", request: 2 })).toEqual({ type: "engineReady", request: 2, stamp });
    expect(loads).toBe(1);
  });

  test("writes the layer from the stored words with no engine, and fails a layer step that cannot be written", async () => {
    const scan = new Uint8Array(readFileSync(new URL("../../fixtures/ocr-scan.pdf", import.meta.url)));
    const handle = ocrHandler(() => Promise.reject(new Error("never loaded")));
    await handle({ type: "open", request: 1, document, bytes: scan.slice().buffer, pictures: [[], [], []] });
    const words = [{ text: "Claim", quad: word("Claim", 100).quad, line: 0, score: 1 }];
    const layered = await handle({ type: "layer", request: 2, document, pages: [words, [], []] });
    if (layered?.reply.type !== "layered") throw new Error("Not layered");
    expect(layered.reply.texts[0]?.ocrWords).toHaveLength(1);
    expect(layered.transfer).toEqual([layered.reply.bytes]);
    const plain = new mupdf.PDFDocument();
    plain.insertPage(-1, plain.addPage([0, 0, 612, 792], 0, plain.newDictionary(), "0 0 m 10 10 l S"));
    await handle({ type: "open", request: 3, document, bytes: plain.saveToBuffer("").asUint8Array().slice().buffer, pictures: [[]] });
    expect(await reply(handle, { type: "layer", request: 4, document, pages: [words] })).toEqual({ type: "layerFailed", request: 4 });
  });

  test("throws on a message it cannot read, and on a page of a document it does not hold open", async () => {
    const handle = ocrHandler(async () => fakeEngine(async () => []).engine);
    await expect(handle({ type: "page", request: 0, document, page: 0 })).rejects.toThrow();
    await expect(handle({ type: "page", request: 1, document, page: 0 })).rejects.toThrow();
    const { bytes, pictures } = sharedPicture();
    await handle({ type: "open", request: 2, document, bytes: bytes.buffer, pictures });
    await expect(handle({ type: "page", request: 3, document, page: 0 })).rejects.toThrow();
    expect(await handle({ type: "close", document })).toBeUndefined();
    await handle({ type: "engine", request: 4 });
    await expect(handle({ type: "page", request: 5, document, page: 0 })).rejects.toThrow();
  });
});
