import { describe, expect, test } from "vitest";
import { isPageIndex } from "../../model/geometry";
import { READER_TAG } from "../../pdf-protocol/messages";
import { pdfClient } from "./client";

/** A client over a worker that is ready and answers only when told to, and what it was sent. */
function opened() {
  const sent: unknown[] = [];
  let say: (data: unknown) => void = () => undefined;
  const client = pdfClient(() => ({ post: (message) => sent.push(message), onMessage: (listener) => (say = listener), onMessageError: () => undefined, onError: () => undefined, terminate: () => undefined }));
  client.start();
  say({ type: "ready", readerTag: READER_TAG });
  const opening = client.open(new Uint8Array(1), []);
  say({ type: "opened", file: 1, document: { pages: [{ index: 0, width: 612, height: 792 }] } });
  return { client, sent, opening, say: (data: unknown) => say(data) };
}

const page = (() => {
  const index = 0;
  if (!isPageIndex(index)) throw new Error("A bad page");
  return index;
})();
const stale = { code: "stale-handle" };

describe("close", () => {
  test("refuses every request about the document opened last, and sends the worker none", async () => {
    const { client, sent, opening } = opened();
    expect(await opening).toMatchObject({ pages: [{ width: 612 }] });
    client.close();
    const before = sent.length;
    expect(await client.render("original", page, 1)).toEqual(stale);
    expect(await client.text(page)).toEqual(stale);
    expect(await client.apply([], { colour: "#000000", label: false }, false)).toEqual(stale);
    expect(await client.show(new Uint8Array(1))).toEqual(stale);
    expect(await client.encode("png")).toEqual(stale);
    expect(sent).toHaveLength(before);
  });

  test("an answer that was on its way is dropped, and another document can be opened", async () => {
    const { client, say } = opened();
    const drawing = client.text(page);
    client.close();
    say({ type: "text", file: 1, page: 0, text: { chars: [] } });
    expect(await drawing).toEqual(stale);
    const again = client.open(new Uint8Array(1), []);
    say({ type: "opened", file: 2, document: { pages: [{ index: 0, width: 10, height: 10 }] } });
    expect(await again).toMatchObject({ pages: [{ width: 10 }] });
    void client.text(page);
  });
});
