import type { WorkerChannel } from "../core/ports";

/** The channel to a worker the host started. */
function channelOf(worker: Worker): WorkerChannel {
  return {
    post: (message, transfer = []) => worker.postMessage(message, transfer),
    onMessage: (listener) => worker.addEventListener("message", (event: MessageEvent<unknown>) => listener(event.data)),
    onMessageError: (listener) => worker.addEventListener("messageerror", () => listener()),
    onError: (listener) => worker.addEventListener("error", () => listener()),
    terminate: () => worker.terminate(),
  };
}

/** Starts the PDF worker, a Web Worker running MuPDF, and gives the channel to it. */
export function startPdfWorker(): WorkerChannel {
  // fallow-ignore-next-line boundary-violation
  return channelOf(new Worker(new URL("../pdf/worker.ts", import.meta.url), { type: "module" }));
}

/** Starts a restore worker: a second PDF worker, from the same script, for restore into an AI's PDF. */
export const startRestoreWorker = (): WorkerChannel => startPdfWorker();

/** Starts a detection worker, a Web Worker running Auto mode's recognizers, and gives the channel to it. */
export function startDetectionWorker(): WorkerChannel {
  // fallow-ignore-next-line boundary-violation
  return channelOf(new Worker(new URL("../detect/detectWorker.ts", import.meta.url), { type: "module" }));
}

/** Starts a model worker, a Web Worker running the model stage's runtime, and gives the channel to it. */
export function startModelWorker(): WorkerChannel {
  // fallow-ignore-next-line boundary-violation
  return channelOf(new Worker(new URL("../detect-model/modelWorker.ts", import.meta.url), { type: "module" }));
}

/** Starts the download worker, a Web Worker that fetches and stores the model's pieces, and gives the channel to it. */
export function startFetchWorker(): WorkerChannel {
  // fallow-ignore-next-line boundary-violation
  return channelOf(new Worker(new URL("../fetch/fetchWorker.ts", import.meta.url), { type: "module" }));
}

/** Starts an OCR worker, a Web Worker running MuPDF and, once asked for, the OCR engine, and gives the channel to it. */
export function startOcrWorker(): WorkerChannel {
  // fallow-ignore-next-line boundary-violation
  return channelOf(new Worker(new URL("../ocr/ocrWorker.ts", import.meta.url), { type: "module" }));
}
