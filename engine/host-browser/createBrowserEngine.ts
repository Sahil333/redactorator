import type { AllowancePort, Engine } from "../api/facade";
import { createEngine } from "../core/createEngine";
import type { FirstStore } from "../core/library/facade";
import { webLocks } from "./locks";
import { startDetectionWorker, startFetchWorker, startModelWorker, startOcrWorker, startPdfWorker, startRestoreWorker } from "./workerChannel";

/**
 * The engine for this page: the PDF worker, detection workers, model workers, restore workers, the
 * download worker, OCR workers, Web Locks, the first store the app worked out, and the account's allowance.
 */
export const createBrowserEngine = (first: FirstStore, allowance: AllowancePort): Engine =>
  createEngine({ ...first, worker: startPdfWorker(), startDetectionWorker, startModelWorker, startRestoreWorker, startFetchWorker, startOcrWorker, lock: webLocks, allowance });
