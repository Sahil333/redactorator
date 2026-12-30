import type { AllowancePort, Engine } from "../api/facade";
import { createEngine } from "../core/createEngine";
import type { FirstStore } from "../core/library/facade";
import { browserImageCodec } from "./imageCodec";
import { webLocks } from "./locks";
import { browserRuler } from "./textRuler";
import { startDetectionWorker, startFetchWorker, startModelWorker, startOcrWorker, startPdfWorker, startRestoreWorker } from "./workerChannel";

/**
 * The engine for this page: the PDF worker, detection workers, model workers, restore workers, the
 * download worker, OCR workers, Web Locks, the browser's image codecs and its measure of text, the first store the app
 * worked out, the account's allowance, and the build's name.
 */
export const createBrowserEngine = (first: FirstStore, allowance: AllowancePort, build: string): Engine =>
  createEngine({ ...first, startPdfWorker, startDetectionWorker, startModelWorker, startRestoreWorker, startFetchWorker, startOcrWorker, lock: webLocks, allowance, codec: browserImageCodec, ruler: browserRuler, build });
