import type { Engine } from "../api/facade";
import { createEngine } from "../core/createEngine";
import type { FirstStore } from "../core/library/facade";
import type { AllowancePort } from "../core/ports";
import { webLocks } from "./locks";
import { startDetectionWorker, startFetchWorker, startModelWorker, startPdfWorker, startRestoreWorker } from "./workerChannel";

// The app implements the allowance (app/account/allowance.ts) and may import the browser host, not the engine's core.
export type { AllowancePort };

/**
 * The engine for this page: the PDF worker, detection workers, model workers, restore workers, the
 * download worker, Web Locks, the first store the app worked out, and the account's allowance.
 */
export const createBrowserEngine = (first: FirstStore, allowance: AllowancePort): Engine =>
  createEngine({ ...first, worker: startPdfWorker(), startDetectionWorker, startModelWorker, startRestoreWorker, startFetchWorker, lock: webLocks, allowance });
