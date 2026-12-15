// The OCR worker's entry: the only file in engine/ocr that knows it runs in a worker. It passes
// each message to the handler, and imports the engine's own file only when the engine is first
// needed (docs/designs/ocr-and-images.md, T45). It runs once MuPDF has loaded, so it says it listens.
import type { OcrReply } from "../ocr-protocol/messages";
import { ocrHandler } from "./handler";

const handle = ocrHandler(() => import("./ocrEngine").then((engine) => engine.load()));

/** An answer that cannot be made is a fault, thrown apart from the message, so nothing of the page reaches the core in it. */
addEventListener("message", (event: MessageEvent<unknown>) => {
  handle(event.data).then(
    (answer) => {
      if (answer !== undefined) postMessage(answer.reply, answer.transfer);
    },
    () =>
      setTimeout(() => {
        throw new Error("The OCR worker could not answer");
      }),
  );
});
postMessage({ type: "ready" } satisfies OcrReply);
