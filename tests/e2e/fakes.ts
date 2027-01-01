// Fakes for failure and timing cases only: at the PDF worker's wire, the detection worker's, and
// the browser's file writes; and the OCR engine, which every browser test that reads replaces
// (docs/designs/ocr-and-images.md, T45). Each is named by what it does and checks itself: the `fakes` fixture (coverage.ts)
// fails a test whose fake never acted, and a hold fails when it is released holding nothing.
import { createHash } from "node:crypto";
import { expect, type BrowserContext, type Page, type Route } from "@playwright/test";
import type { CheckReport } from "../../engine/model/check";
import type { ReaderTag } from "../../engine/model/document";
import type { DetectReply, DetectRequest } from "../../engine/detect-protocol/messages";
import type { ModelFiles } from "../../engine/fetch-protocol/messages";
import type { ModelStageErrorCode } from "../../engine/model/errors";
import type { Hit } from "../../engine/model/findings";
import { modelSpec } from "../../engine/model/modelSpec";
import type { ModelReply, ModelRequest } from "../../engine/model-protocol/messages";
import { READER_TAG, type PdfError, type PdfReply, type PdfRequest } from "../../engine/pdf-protocol/messages";

/** A message as it crosses the wire: the same shape, with plain numbers for branded ones. */
type Wire<T> = T extends number
  ? number
  : T extends string | boolean | undefined | ArrayBuffer | Uint8ClampedArray
    ? T
    : T extends readonly (infer E)[]
      ? Wire<E>[]
      : { -readonly [K in keyof T]: Wire<T[K]> };

/** The PDF worker's global scope, as a fake running in it sees it. */
interface WorkerScope {
  postMessage: (message: Wire<PdfReply>, transfer?: Transferable[]) => void;
  addEventListener(type: "message", listener: (event: MessageEvent<Wire<PdfRequest>>) => void): void;
}

/** Tells the test, through the page, that the fake `key` acted, from the page or the PDF worker. */
type Acted = (key: string) => void;

function acted(key: string): void {
  new BroadcastChannel("fakes").postMessage(key);
}

/** Source that runs `fake` in the scope it is loaded into, the PDF worker or the page, with `args` copied in as JSON. */
function sourceOf<S, A extends unknown[]>(fake: (scope: S, acted: Acted, ...args: A) => void, ...args: A): string {
  return `(${String(fake)})(globalThis, ${String(acted)}, ...${JSON.stringify(args)});`;
}

interface PageFakes {
  /** How many times each fake acted, by key. */
  readonly acted: Map<string, number>;
  /** Every act, in the order the page heard of them. */
  readonly log: string[];
  /** The fakes that must have acted by the end of the test. */
  readonly expected: Set<string>;
  /** The PDF worker's script: replaced, or the real one with preludes run before it. */
  worker: { readonly script: string } | { readonly preludes: string[] } | undefined;
  served: boolean;
  /** The detection worker's script, replaced by `fakeDetection`. */
  detection: { readonly script: string; served: boolean } | undefined;
  /** The model worker's script, replaced by `fakeModel`: how many times it was served. */
  model: { readonly script: string; served: number } | undefined;
  /** The OCR engine's file, replaced by `fakeOcrEngine`: how many times it was served, and whether it must be. */
  ocr: { served: number; readonly asked: boolean } | undefined;
}

const installed = new Map<Page, PageFakes>();

/** The page's embedder policy, which a worker script must also carry or the browser refuses to run it. */
const workerHeaders = { "Cross-Origin-Embedder-Policy": "require-corp" };

/** Passes on to the test each act a fake reports. */
function listenToWorker() {
  new BroadcastChannel("fakes").onmessage = ({ data }) => void Reflect.get(globalThis, "fakeActed")(data);
}

async function fakesOf(page: Page): Promise<PageFakes> {
  const known = installed.get(page);
  if (known !== undefined) return known;
  const fakes: PageFakes = { acted: new Map(), log: [], expected: new Set(), worker: undefined, served: false, detection: undefined, model: undefined, ocr: undefined };
  installed.set(page, fakes);
  await page.exposeFunction("fakeActed", (key: string) => {
    fakes.acted.set(key, (fakes.acted.get(key) ?? 0) + 1);
    fakes.log.push(key);
  });
  await page.addInitScript(listenToWorker);
  if (page.url().startsWith("http")) await page.evaluate(listenToWorker);
  return fakes;
}

async function fakeWorker(page: Page, key: string, change: { readonly script: string } | { readonly prelude: string }): Promise<PageFakes> {
  const fakes = await fakesOf(page);
  const { worker } = fakes;
  if (worker === undefined) {
    await page.route("**/assets/worker-*.js", async (route) => {
      fakes.served = true;
      if (fakes.worker !== undefined && "script" in fakes.worker) {
        await route.fulfill({ contentType: "text/javascript", headers: workerHeaders, body: fakes.worker.script });
        return;
      }
      const response = await route.fetch();
      await route.fulfill({ response, body: `${fakes.worker?.preludes.join("\n") ?? ""}\n${await response.text()}` });
    });
  }
  if ("script" in change) {
    if (worker !== undefined) throw new Error(`${key} replaces the PDF worker, which another fake already changes`);
    fakes.worker = { script: change.script };
  } else if (worker === undefined) {
    fakes.worker = { preludes: [change.prelude] };
  } else if ("preludes" in worker) {
    worker.preludes.push(change.prelude);
  } else {
    throw new Error(`${key} wraps the PDF worker, which another fake has replaced`);
  }
  return fakes;
}

/** A fake in the PDF worker that must act before the test ends. */
async function workerFake(page: Page, key: string, change: { readonly script: string } | { readonly prelude: string }): Promise<void> {
  (await fakeWorker(page, key, change)).expected.add(key);
}

/** Waits until the fake `key` has held something, so releasing it lets that go. */
async function heldSomething(fakes: PageFakes, key: string): Promise<void> {
  await expect.poll(() => fakes.acted.get(key) ?? 0, { message: `${key} was released without holding anything` }).toBeGreaterThan(0);
}

/** The PDF worker throws as it starts. */
export async function failWorkerStart(page: Page): Promise<void> {
  const script = sourceOf((_: unknown, acted) => {
    acted("failWorkerStart");
    throw new Error("The fake PDF worker failed to start");
  });
  await workerFake(page, "failWorkerStart", { script });
}

/** The PDF worker loads but never says it is ready. */
export async function neverReady(page: Page): Promise<void> {
  const script = sourceOf((_: unknown, acted) => acted("neverReady"));
  await workerFake(page, "neverReady", { script });
}

/** The PDF worker says it is ready, then sends `message`. */
export async function replyWith(page: Page, message: unknown): Promise<void> {
  const script = sourceOf(
    (scope: { postMessage: (message: unknown) => void }, acted, reply: unknown, readerTag: ReaderTag) => {
      scope.postMessage({ type: "ready", readerTag });
      acted("replyWith");
      scope.postMessage(reply);
    },
    message,
    READER_TAG,
  );
  await workerFake(page, "replyWith", { script });
}

/**
 * A PDF worker that says every file is a one-page PDF, its own working copy, holds back its answer
 * to the first document opened, then sends it once the second is opened, and fails the second.
 */
export async function staleOpenReply(page: Page): Promise<void> {
  const script = sourceOf((scope: WorkerScope, acted, readerTag: ReaderTag) => {
    scope.postMessage({ type: "ready", readerTag });
    let first: number | undefined;
    scope.addEventListener("message", ({ data }) => {
      if (data.type === "prepare") {
        scope.postMessage({ type: "prepared", preparation: data.preparation, preparedBytes: data.bytes, reading: { texts: [{ chars: [] }], images: [] }, removed: [] }, [data.bytes]);
        return;
      }
      if (data.type !== "open") return;
      if (first === undefined) {
        first = data.file;
        return;
      }
      acted("staleOpenReply");
      scope.postMessage({ type: "opened", file: first, document: { pages: [{ index: 0, width: 612, height: 792 }] } });
      scope.postMessage({ type: "error", file: data.file, error: { code: "open-failed", message: "Second file failed." } });
    });
  }, READER_TAG);
  await workerFake(page, "staleOpenReply", { script });
}

/** The PDF worker prepares the first file it is given, then throws on the next preparation instead of answering it. */
export async function stopWorkerAfter(page: Page): Promise<void> {
  const prelude = sourceOf((scope: WorkerScope, acted) => {
    let seen = 0;
    scope.addEventListener("message", (event) => {
      if (event.data.type !== "prepare") return;
      seen++;
      if (seen === 1) return;
      event.stopImmediatePropagation();
      acted("stopWorkerAfter");
      throw new Error("The fake stopped the PDF worker");
    });
  });
  await workerFake(page, "stopWorkerAfter", { prelude });
}

/** The PDF worker answers `passed` requests about a file's password of the kind `type`, then throws on the next instead of answering it. */
export async function stopWorkerOnPassword(page: Page, type: "tryPassword" | "unlock", passed = 0): Promise<void> {
  const prelude = sourceOf((scope: WorkerScope, acted, type: string, passed: number) => {
    let seen = 0;
    scope.addEventListener("message", (event) => {
      if (event.data.type !== type || seen++ < passed) return;
      event.stopImmediatePropagation();
      acted("stopWorkerOnPassword");
      throw new Error("The fake stopped the PDF worker");
    });
  }, type, passed);
  await workerFake(page, "stopWorkerOnPassword", { prelude });
}

/** The PDF worker answers that it could not unlock a file, whichever it is asked to: no synthetic fixture brings that about. */
export async function failUnlocks(page: Page): Promise<void> {
  const prelude = sourceOf((scope: WorkerScope, acted) => {
    scope.addEventListener("message", (event) => {
      const { data } = event;
      if (data.type !== "unlock") return;
      event.stopImmediatePropagation();
      acted("failUnlocks");
      scope.postMessage({ type: "not-unlocked", attempt: data.attempt, error: { code: "unlock-failed" } });
    });
  });
  await workerFake(page, "failUnlocks", { prelude });
}

/**
 * A restore worker throws on the second PDF it is asked to restore instead of answering. Only the
 * restore worker is asked to restore, so the project's PDF worker, which runs the same script, goes on.
 */
export async function stopRestoreWorker(page: Page): Promise<void> {
  const prelude = sourceOf((scope: WorkerScope, acted) => {
    let seen = 0;
    scope.addEventListener("message", (event) => {
      if (event.data.type !== "restore") return;
      seen++;
      if (seen === 1) return;
      event.stopImmediatePropagation();
      acted("stopRestoreWorker");
      throw new Error("The fake stopped the restore worker");
    });
  });
  await workerFake(page, "stopRestoreWorker", { prelude });
}

/** From the PDF worker's next start, it throws on a search for values instead of answering it: the first after `after` it answered. */
export async function stopWorkerOnSearch(page: Page, after = 0): Promise<void> {
  const prelude = sourceOf((scope: WorkerScope, acted, after: number) => {
    let passed = 0;
    scope.addEventListener("message", (event) => {
      if (event.data.type !== "match" || passed++ < after) return;
      event.stopImmediatePropagation();
      acted("stopWorkerOnSearch");
      throw new Error("The fake stopped the PDF worker");
    });
  }, after);
  await workerFake(page, "stopWorkerOnSearch", { prelude });
}

/** The PDF worker sends the text of the page at `pageIndex` `ms` late. */
export async function delayPageText(page: Page, pageIndex: number, ms: number): Promise<void> {
  const prelude = sourceOf(
    (scope: WorkerScope, acted, pageIndex: number, ms: number) => {
      const send = scope.postMessage.bind(scope);
      scope.postMessage = (message, transfer) => {
        if (message.type !== "text" || message.page !== pageIndex) return send(message, transfer);
        acted("delayPageText");
        setTimeout(() => send(message, transfer), ms);
      };
    },
    pageIndex,
    ms,
  );
  await workerFake(page, "delayPageText", { prelude });
}

/** Each text mark in an apply request runs past the page's text, as if the app sent an edit the worker's text does not hold. */
export async function tamperApply(page: Page): Promise<void> {
  const prelude = sourceOf((scope: WorkerScope, acted) => {
    scope.addEventListener("message", ({ data }) => {
      if (data.type !== "apply") return;
      for (const edit of data.edits) {
        if (edit.kind !== "text") continue;
        edit.end += 10000;
        acted("tamperApply");
      }
    });
  });
  await workerFake(page, "tamperApply", { prelude });
}

/**
 * The PDF worker refuses each Preview with the next of `errors` in turn, as its gate would, without
 * writing: for refusals no synthetic fixture brings about.
 */
export async function refuseApply(page: Page, errors: readonly Wire<PdfError>[]): Promise<void> {
  const prelude = sourceOf(
    (scope: WorkerScope, acted, errors: Wire<PdfError>[]) => {
      let next = 0;
      scope.addEventListener("message", (event) => {
        const { data } = event;
        const error = errors[next];
        if (data.type !== "apply" || error === undefined) return;
        event.stopImmediatePropagation();
        next++;
        acted("refuseApply");
        scope.postMessage({ type: "error", file: data.file, error });
      });
    },
    [...errors],
  );
  await workerFake(page, "refuseApply", { prelude });
}

/**
 * The PDF worker gives out each cleaned file with what its check found replaced by the next of
 * `reports`, in order; once they are used up, files go out as the worker made them.
 */
export async function warnApply(page: Page, reports: readonly Wire<CheckReport>[]): Promise<void> {
  const prelude = sourceOf(
    (scope: WorkerScope, acted, reports: Wire<CheckReport>[]) => {
      let next = 0;
      const send = scope.postMessage.bind(scope);
      scope.postMessage = (message, transfer) => {
        const warnings = reports[next];
        if (message.type !== "applied" || warnings === undefined) return send(message, transfer);
        next++;
        acted("warnApply");
        return send({ ...message, warnings }, transfer);
      };
    },
    [...reports],
  );
  await workerFake(page, "warnApply", { prelude });
}

/** The PDF worker sends each cleaned output `ms` late. */
export async function delayApplied(page: Page, ms: number): Promise<void> {
  const prelude = sourceOf(
    (scope: WorkerScope, acted, ms: number) => {
      const send = scope.postMessage.bind(scope);
      scope.postMessage = (message, transfer) => {
        if (message.type !== "applied") return send(message, transfer);
        acted("delayApplied");
        setTimeout(() => send(message, transfer), ms);
      };
    },
    ms,
  );
  await workerFake(page, "delayApplied", { prelude });
}

/**
 * The PDF worker fails to draw the original's page at `pageIndex` the first time it is asked, and
 * holds that answer back until the next apply is asked, so it arrives while the apply runs. The
 * returned function waits until the page has been asked for.
 */
export async function failRenderUntilApply(page: Page, pageIndex: number, message: string): Promise<() => Promise<void>> {
  const key = "failRenderUntilApply";
  const prelude = sourceOf(
    (scope: WorkerScope, acted, key: string, pageIndex: number, message: string) => {
      let failure: Wire<PdfReply> | "sent" | undefined;
      scope.addEventListener("message", (event) => {
        const { data } = event;
        if (failure === undefined && data.type === "render" && data.source === "original" && data.page === pageIndex) {
          event.stopImmediatePropagation();
          failure = { type: "error", file: data.file, error: { code: "render-failed", message } };
          acted(key);
        } else if (failure !== undefined && failure !== "sent" && data.type === "apply") {
          // Sent before the worker reads the apply, as it would answer a request asked before it.
          scope.postMessage(failure);
          failure = "sent";
        }
      });
    },
    key,
    pageIndex,
    message,
  );
  const fakes = await fakeWorker(page, key, { prelude });
  fakes.expected.add(key);
  return () => heldSomething(fakes, key);
}

/**
 * Once a document opens, and after its first pages have had time to be drawn, the PDF worker sends
 * an error about it that answers no request.
 */
export const errorAfterOpen = (page: Page, message: string) => errorAfter(page, "errorAfterOpen", { after: "opened", message });

/** Once the PDF worker is ready, it reports a request it could not read, which names no document. */
export const errorAfterReady = (page: Page, message: string) => errorAfter(page, "errorAfterReady", { after: "ready", message });

/**
 * The real PDF worker, which after each `after` reply sends an error with `message`: about the
 * document that reply names, a second later, or, after `ready`, about no document at once.
 */
async function errorAfter(page: Page, key: string, options: { readonly after: "ready" | "opened"; readonly message: string }): Promise<void> {
  const prelude = sourceOf(
    (scope: WorkerScope, acted, key: string, { after, message }: typeof options) => {
      const send = scope.postMessage.bind(scope);
      scope.postMessage = (reply, transfer) => {
        send(reply, transfer);
        if (reply.type === "ready" && after === "ready") {
          acted(key);
          send({ type: "error", file: undefined, error: { code: "bad-message", message } });
        }
        if (reply.type !== "opened" || after !== "opened") return;
        const { file } = reply;
        setTimeout(() => {
          acted(key);
          send({ type: "error", file, error: { code: "render-failed", message } });
        }, 1000);
      };
    },
    key,
    options,
  );
  await workerFake(page, key, { prelude });
}

/**
 * Holds the PDF worker's replies of `type` from its next start, after the first `after` of them,
 * until the returned function releases them.
 */
async function holdWorkerReplies(page: Page, key: string, type: PdfReply["type"], after = 0): Promise<() => Promise<void>> {
  const prelude = sourceOf(
    (scope: WorkerScope, acted, key: string, type: string, after: number) => {
      const send = scope.postMessage.bind(scope);
      const held: [Wire<PdfReply>, Transferable[] | undefined][] = [];
      let holding = true;
      let passed = 0;
      new BroadcastChannel(`release ${key}`).onmessage = () => {
        holding = false;
        for (const [message, transfer] of held.splice(0)) send(message, transfer);
      };
      scope.postMessage = (message, transfer) => {
        if (!holding || message.type !== type || passed++ < after) return send(message, transfer);
        held.push([message, transfer]);
        acted(key);
      };
    },
    key,
    type,
    after,
  );
  return releaser(page, await fakeWorker(page, key, { prelude }), key);
}

/** The function that ends the PDF worker's fake `key`, once it has acted, by a message on its `release` channel. */
function releaser(page: Page, fakes: PageFakes, key: string): () => Promise<void> {
  return async () => {
    await heldSomething(fakes, key);
    await page.evaluate((key) => new BroadcastChannel(`release ${key}`).postMessage("release"), key);
  };
}

/** Holds the answer to every search an approval runs, from the PDF worker's next start, until released. */
export const holdApprovalSearch = (page: Page) => holdWorkerReplies(page, "holdApprovalSearch", "matched");

/** Holds each file the PDF worker writes, from its next start and after the first `after` of them, until released: the approval's file is made behind its dialog meanwhile. */
export const holdApplied = (page: Page, after = 0) => holdWorkerReplies(page, "holdApplied", "applied", after);

/** Holds the PDF worker's pages' text, from its next start and after the first `after` pages, until released. */
export const holdPageTexts = (page: Page, after = 0) => holdWorkerReplies(page, "holdPageTexts", "text", after);

/** Holds the PDF worker's preparation of each added file, from its next start and after the first `after` files, until released. */
export const holdPreparation = (page: Page, after = 0) => holdWorkerReplies(page, "holdPreparation", "prepared", after);

/**
 * Holds every write to a file named `file` in the browser's storage, or to any file, from now on
 * and after a reload, until the returned function releases them: newest first, as a disk might
 * finish them, so a write that must land last only does if it waited for the others.
 */
export async function holdWrites(page: Page, file?: string): Promise<() => Promise<void>> {
  const fakes = await fakesOf(page);
  const install = (file: string | null) => {
    const original = FileSystemFileHandle.prototype.createWritable;
    const held: (() => void)[] = [];
    let holding = true;
    Reflect.set(globalThis, "releaseWrites", () => {
      holding = false;
      for (const go of held.splice(0).reverse()) go();
    });
    FileSystemFileHandle.prototype.createWritable = async function (...args) {
      if (holding && (file === null || this.name === file)) {
        const released = new Promise<void>((resolve) => held.push(resolve));
        void Reflect.get(globalThis, "fakeActed")("holdWrites");
        await released;
      }
      return original.apply(this, args);
    };
  };
  await page.addInitScript(install, file ?? null);
  if (page.url().startsWith("http")) await page.evaluate(install, file ?? null);
  return async () => {
    await heldSomething(fakes, "holdWrites");
    await page.evaluate(() => Reflect.get(globalThis, "releaseWrites")());
  };
}

/** Run in the page: holds the `nth` read of a file named `file`, its bytes read at once, until `releaseRead` is called. */
function holdReads({ file, nth, key }: { readonly file: string; readonly nth: number; readonly key: string }) {
  const original = Blob.prototype.bytes;
  const { promise: released, resolve } = Promise.withResolvers<void>();
  let count = 0;
  Reflect.set(globalThis, "releaseRead", resolve);
  Blob.prototype.bytes = async function () {
    const bytes = await original.call(this);
    if (this instanceof File && this.name === file && ++count === nth) {
      void Reflect.get(globalThis, "fakeActed")(key);
      await released;
    }
    return bytes;
  };
}

async function releaseRead(page: Page, fakes: PageFakes, key: string): Promise<void> {
  await heldSomething(fakes, key);
  await page.evaluate(() => Reflect.get(globalThis, "releaseRead")());
}

/**
 * Holds the `nth` read from now on (counting from 1) of a file named `file`: its bytes are read at
 * once, as the file is then, and handed over only on release.
 */
export async function holdRead(page: Page, file: string, nth: number): Promise<() => Promise<void>> {
  const fakes = await fakesOf(page);
  await page.evaluate(holdReads, { file, nth, key: "holdRead" });
  return () => releaseRead(page, fakes, "holdRead");
}

/** As `holdRead`, but counting from the start of each later load of the page, so a read made as the app starts can be held. */
export async function holdReadFromStart(page: Page, file: string, nth: number): Promise<() => Promise<void>> {
  const fakes = await fakesOf(page);
  await page.addInitScript(holdReads, { file, nth, key: "holdReadFromStart" });
  return () => releaseRead(page, fakes, "holdReadFromStart");
}

/** Run in the page: the `nth` read of a file named `file` fails, as an unreadable disk would. */
function failRead({ file, nth }: { readonly file: string; readonly nth: number }) {
  const original = Blob.prototype.bytes;
  let count = 0;
  Blob.prototype.bytes = async function () {
    if (this instanceof File && this.name === file && ++count === nth) {
      void Reflect.get(globalThis, "fakeActed")("failReadFromStart");
      throw new DOMException("The file could not be read", "NotReadableError");
    }
    return original.call(this);
  };
}

/** Fails the `nth` read of a file named `file`, counting from the start of each later load of the page (from 1). */
export async function failReadFromStart(page: Page, file: string, nth: number): Promise<void> {
  (await fakesOf(page)).expected.add("failReadFromStart");
  await page.addInitScript(failRead, { file, nth });
}

/** Holds the browser's deletes of files and folders named `name`, from now on, until the returned function releases them. */
export async function holdRemoves(page: Page, name: string): Promise<() => Promise<void>> {
  const fakes = await fakesOf(page);
  await page.evaluate((held) => {
    const original = FileSystemDirectoryHandle.prototype.removeEntry;
    const { promise: released, resolve } = Promise.withResolvers<void>();
    Reflect.set(globalThis, "releaseRemoves", resolve);
    FileSystemDirectoryHandle.prototype.removeEntry = async function (entry, options) {
      if (entry === held) {
        void Reflect.get(globalThis, "fakeActed")("holdRemoves");
        await released;
      }
      return original.call(this, entry, options);
    };
  }, name);
  return async () => {
    await heldSomething(fakes, "holdRemoves");
    await page.evaluate(() => Reflect.get(globalThis, "releaseRemoves")());
  };
}

/** Makes every write to the browser's private storage fail from now on, or only the `nth` one (counting from 1). */
export async function failWrites(page: Page, nth?: number): Promise<void> {
  (await fakesOf(page)).expected.add("failWrites");
  await page.evaluate((only) => {
    const original = FileSystemFileHandle.prototype.createWritable;
    let count = 0;
    Reflect.set(globalThis, "restoreWrites", () => {
      FileSystemFileHandle.prototype.createWritable = original;
    });
    FileSystemFileHandle.prototype.createWritable = async function (...args) {
      count++;
      Reflect.set(globalThis, "writeAttempts", count);
      if (only !== undefined && count !== only) return original.apply(this, args);
      await Reflect.get(globalThis, "fakeActed")("failWrites");
      throw new DOMException("The disk is full", "QuotaExceededError");
    };
  }, nth);
}

/** Makes every write to a file whose name `named` matches fail from now on, as a full disk would, until `restoreWrites`. */
export async function failWritesTo(page: Page, named: RegExp): Promise<void> {
  (await fakesOf(page)).expected.add("failWrites");
  await page.evaluate((source) => {
    const pattern = new RegExp(source);
    const original = FileSystemFileHandle.prototype.createWritable;
    Reflect.set(globalThis, "restoreWrites", () => {
      FileSystemFileHandle.prototype.createWritable = original;
    });
    FileSystemFileHandle.prototype.createWritable = async function (...args) {
      if (!pattern.test(this.name)) return original.apply(this, args);
      await Reflect.get(globalThis, "fakeActed")("failWrites");
      throw new DOMException("The disk is full", "QuotaExceededError");
    };
  }, named.source);
}

/** Lets writes through again after `failWrites`. */
export const restoreWrites = (page: Page) => page.evaluate(() => Reflect.get(globalThis, "restoreWrites")());

/** Run in the page: makes each delete of a file or folder named `name` fail, as one another program holds open would. */
function failRemoves(name: string) {
  const original = FileSystemDirectoryHandle.prototype.removeEntry;
  Reflect.set(globalThis, "restoreRemoves", () => {
    FileSystemDirectoryHandle.prototype.removeEntry = original;
  });
  FileSystemDirectoryHandle.prototype.removeEntry = async function (...args) {
    if (args[0] !== name) return original.apply(this, args);
    await Reflect.get(globalThis, "fakeActed")("failRemovesOf");
    throw new DOMException("The file is in use", "NoModificationAllowedError");
  };
}

/** Makes each delete of a file or folder named `name` fail until `restoreRemoves`, or the page is loaded again. */
export async function failRemovesOf(page: Page, name: string): Promise<void> {
  (await fakesOf(page)).expected.add("failRemovesOf");
  await page.evaluate(failRemoves, name);
}

/** Lets deletes through again after `failRemovesOf`. */
export const restoreRemoves = (page: Page) => page.evaluate(() => Reflect.get(globalThis, "restoreRemoves")());

/** As `failRemovesOf`, from the start of each later load of the page, so a delete made as the project opens fails too. */
export async function failRemovesFromStart(page: Page, name: string): Promise<void> {
  (await fakesOf(page)).expected.add("failRemovesOf");
  await page.addInitScript(failRemoves, name);
}

/** How many writes `failWrites` has seen. */
export const writeAttempts = (page: Page): Promise<unknown> => page.evaluate(() => Reflect.get(globalThis, "writeAttempts"));

/** Counts, from now on, the writes this page starts to files named `file`; the returned function reads the count. */
export async function countWrites(page: Page, file: string): Promise<() => Promise<number>> {
  const fakes = await fakesOf(page);
  const key = `countWrites ${file}`;
  fakes.expected.add(key);
  await page.evaluate(
    ({ file, key }) => {
      const original = FileSystemFileHandle.prototype.createWritable;
      FileSystemFileHandle.prototype.createWritable = async function (...args) {
        if (this.name === file) await Reflect.get(globalThis, "fakeActed")(key);
        return original.apply(this, args);
      };
    },
    { file, key },
  );
  return async () => fakes.acted.get(key) ?? 0;
}

/** Reports each WebSocket or EventSource constructed in this scope, and still constructs it. */
function watchConnections(scope: object, acted: Acted): void {
  for (const name of ["WebSocket", "EventSource"]) {
    const original: unknown = Reflect.get(scope, name);
    if (typeof original !== "function") continue;
    Reflect.set(scope, name, new Proxy(original, {
      construct(target, args, newTarget) {
        acted(`connection ${name}`);
        return Reflect.construct(target, args, newTarget);
      },
    }));
  }
}

/**
 * Watches, from now on, the page and the PDF worker for WebSocket and EventSource connections;
 * the returned function lists those made.
 */
export async function connectionsMade(page: Page): Promise<() => string[]> {
  const watch = sourceOf(watchConnections);
  const fakes = await fakeWorker(page, "connectionsMade", { prelude: watch });
  await page.addInitScript(watch);
  if (page.url().startsWith("http")) await page.evaluate(watch);
  return () => [...fakes.acted.keys()].filter((key) => key.startsWith("connection "));
}

/**
 * From when the returned function is called, the page reads the first pixel of each picture it draws
 * on an offscreen canvas inverted, as a decoder that does not give back what a file holds would: the
 * check on an image file's final bytes then finds them changed (docs/designs/ocr-and-images.md, T39).
 */
export async function alterDecodedPixels(page: Page): Promise<() => Promise<void>> {
  (await fakesOf(page)).expected.add("alterDecodedPixels");
  const alter = sourceOf((scope: typeof globalThis, acted) => {
    const read = OffscreenCanvasRenderingContext2D.prototype.getImageData;
    OffscreenCanvasRenderingContext2D.prototype.getImageData = function (this: OffscreenCanvasRenderingContext2D, ...args: Parameters<typeof read>) {
      const image = read.apply(this, args);
      if (Reflect.get(scope, "alterDecoded") !== true) return image;
      image.data[0] = 255 - (image.data[0] ?? 0);
      acted("alterDecodedPixels");
      return image;
    };
  });
  await page.addInitScript(alter);
  return async () => {
    await page.evaluate(() => Reflect.set(globalThis, "alterDecoded", true));
  };
}

/** The detection worker's global scope, as a fake running in it sees it. */
export interface DetectionWorkerScope {
  postMessage: (message: Wire<DetectReply>) => void;
  addEventListener(type: "message", listener: (event: MessageEvent<Wire<DetectRequest>>) => void): void;
}

/**
 * Serves `fake` in place of the detection worker's script, run in the worker's scope with `args`
 * copied in as JSON. It must call `acted` before the test ends.
 */
export async function fakeDetection<A extends unknown[]>(page: Page, fake: (scope: DetectionWorkerScope, acted: () => void, ...args: A) => void, ...args: A): Promise<void> {
  const fakes = await fakesOf(page);
  if (fakes.detection !== undefined) throw new Error("The detection worker is already faked");
  const detection = { script: `(${String(fake)})(globalThis, () => (${String(acted)})("fakeDetection"), ...${JSON.stringify(args)});`, served: false };
  fakes.detection = detection;
  fakes.expected.add("fakeDetection");
  await page.route("**/assets/detectWorker-*.js", async (route) => {
    detection.served = true;
    await route.fulfill({ contentType: "text/javascript", headers: workerHeaders, body: detection.script });
  });
}

/** A value the fake model finds on a page: its text, found where it first appears there; its kind's mark type; the model's label; whether it is strong. */
export interface FakeModelHit {
  readonly text: string;
  readonly identifier: string;
  readonly label: string;
  readonly strong?: boolean;
}

/**
 * What the fake model worker does at a step: answer; wait for `releaseModel` and then answer;
 * fail with a code; die, as a worker whose script throws; or, for a page, answer with a hit that
 * lies outside it.
 */
export type FakeModelStep = "answer" | "hold" | "die" | "outside" | { readonly failed: ModelStageErrorCode };

/** How the fake model worker answers the model protocol. */
export interface FakeModelPlan {
  /** What `load` gets; by default "answer", which is `ready`. */
  readonly load?: FakeModelStep;
  /** What a page gets, by its index; by default "answer". */
  readonly pages?: Readonly<Record<number, FakeModelStep>>;
  /** The values found on each page, by its index. */
  readonly hits?: Readonly<Record<number, readonly FakeModelHit[]>>;
  /** How many parts each page is read in, held before each: after `n` of them its first `n` hits are told. By default it is read whole. */
  readonly parts?: number;
  /** The spans the guards dropped on each page that answers. */
  readonly dropped?: number;
  /** Whether a hit of a kind the last `load` did not carry is left out, as the model worker leaves it out; by default every hit is sent. */
  readonly onlyKindsLoaded?: boolean;
  readonly specId: string;
}

/** The model worker's global scope, as the fake running in it sees it. */
interface ModelWorkerScope {
  postMessage: (message: Wire<ModelReply>) => void;
  addEventListener(type: "message", listener: (event: MessageEvent<Wire<ModelRequest>>) => void): void;
}

/**
 * The fake model worker. As it starts it reports the findings files in private storage, so a test
 * sees what was written before it ran; it reports each `load` with its kinds.
 */
function modelWorker(scope: ModelWorkerScope, acted: Acted, plan: FakeModelPlan) {
  /** Every findings file in private storage, by its path. */
  async function findingsFiles(folder: FileSystemDirectoryHandle, path: string): Promise<string[]> {
    const found: string[] = [];
    for await (const [name, entry] of folder.entries()) {
      const at = `${path}/${name}`;
      if (entry instanceof FileSystemDirectoryHandle) found.push(...(await findingsFiles(entry, at)));
      else if (path.endsWith("/findings-4")) found.push(at);
    }
    return found;
  }
  let releases: (() => void)[] = [];
  new BroadcastChannel("fakeModel").onmessage = () => {
    for (const go of releases) go();
    releases = [];
  };
  const started = navigator.storage
    .getDirectory()
    .then((root) => findingsFiles(root, ""))
    .then((files) => acted(`fakeModel started ${JSON.stringify(files.sort())}`));

  /** Answers as `step` says, with `answer` for "answer". */
  async function stepped(step: FakeModelStep, run: number, answer: () => Wire<ModelReply>): Promise<void> {
    if (step === "hold") {
      acted("fakeModel held");
      await new Promise<void>((resolve) => releases.push(resolve));
    }
    if (step === "die") {
      setTimeout(() => {
        throw new Error("The fake model worker dies");
      });
      return;
    }
    if (typeof step === "object") {
      scope.postMessage({ type: "failed", run, code: step.failed, threads: 4 });
      return;
    }
    scope.postMessage(answer());
  }

  let kindsLoaded: readonly string[] = [];

  /** The hits of page `page`, each where its text first appears in `chars`. */
  function hitsOn(page: number, chars: readonly string[]): Wire<Hit>[] {
    const planned = (plan.hits?.[page] ?? []).filter(({ identifier }) => plan.onlyKindsLoaded !== true || kindsLoaded.includes(identifier));
    return planned.flatMap(({ text, identifier, label, strong }): Wire<Hit>[] => {
      for (let start = 0; start < chars.length; start++) {
        let end = start;
        let read = "";
        while (end < chars.length && read.length < text.length) read += chars[end++];
        if (read === text) {
          return [{ page, start, end, text, identifier, evidence: [{ kind: "model", level: strong === true ? "labelled" : "format" }], rule: label, recognizer: `model:${plan.specId}` }];
        }
      }
      return [];
    });
  }

  scope.addEventListener("message", ({ data }) => {
    void started.then(() => {
      if (data.type === "load") {
        acted(`fakeModel load ${JSON.stringify(data.kinds)}`);
        kindsLoaded = data.kinds;
        return stepped(plan.load ?? "answer", data.run, () => ({ type: "ready", run: data.run, specId: plan.specId, threads: 4 }));
      }
      const step = plan.pages?.[data.page] ?? "answer";
      const outside: Wire<Hit> = { page: data.page, start: 0, end: data.chars.length + 1, text: "x", identifier: "person", evidence: [{ kind: "model", level: "format" }], rule: "person", recognizer: `model:${plan.specId}` };
      const hits = step === "outside" ? [outside] : hitsOn(data.page, data.chars);
      const inParts = async () => {
        for (let read = 0; read < (plan.parts ?? 0); read++) {
          scope.postMessage({ type: "part", run: data.run, page: data.page, read, of: plan.parts ?? 0, hits: hits.slice(0, read), dropped: 0 });
          acted("fakeModel held");
          await new Promise<void>((resolve) => releases.push(resolve));
        }
      };
      return inParts().then(() => stepped(step === "outside" ? "answer" : step, data.run, () => ({ type: "hits", run: data.run, page: data.page, hits, dropped: plan.dropped ?? 0 })));
    });
  });
}

/** What a test reads of the fake model worker. */
export interface ModelFake {
  /** How many model workers were started. */
  readonly started: () => number;
  /** The findings files each model worker found in private storage as it started, in the order they started. */
  readonly filesAtStart: () => string[][];
  /** The kinds of each `load`, in order. */
  readonly loads: () => string[][];
  /** Answers every step the fake holds. */
  release(): Promise<void>;
}

/**
 * Serves a fake in place of the model worker's script, answering the model protocol as `plan`
 * says, with its embedder header (docs/designs/model-stage.md, Technical Plan, section 14).
 */
export async function fakeModel(page: Page, plan: FakeModelPlan): Promise<ModelFake> {
  const fakes = await fakesOf(page);
  if (fakes.model !== undefined) throw new Error("The model worker is already faked");
  const model = { script: `(${String(modelWorker)})(globalThis, ${String(acted)}, ${JSON.stringify(plan)});`, served: 0 };
  fakes.model = model;
  await page.route("**/assets/modelWorker*.js", async (route) => {
    model.served += 1;
    await route.fulfill({ contentType: "text/javascript", headers: workerHeaders, body: model.script });
  });
  const reported = (report: string) => fakes.log.filter((key) => key.startsWith(`fakeModel ${report} `)).map((key) => key.slice(`fakeModel ${report} `.length));
  const texts = (json: string) => {
    const parsed: unknown = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.filter((each) => typeof each === "string") : [];
  };
  let released = 0;
  return {
    started: () => model.served,
    filesAtStart: () => reported("started").map(texts),
    loads: () => reported("load").map(texts),
    release: async () => {
      released += 1;
      await expect.poll(() => fakes.log.filter((key) => key === "fakeModel held").length, { message: "fakeModel was released holding nothing" }).toBeGreaterThanOrEqual(released);
      await page.evaluate(() => new BroadcastChannel("fakeModel").postMessage("release"));
    },
  };
}

/**
 * How a fake piece of the model is served: whole; cut short, half its bytes; never, until the
 * download worker's stall time has passed; with its first byte changed; or whole once `release`
 * is called.
 */
export type Serving = "whole" | "cut" | "stall" | "wrong-byte" | "held";

/** A fake model's files, as `fakeModelFiles` lists and serves them. */
export interface FakeModel {
  /** The `model-files.json` it serves. */
  readonly files: ModelFiles;
  /** Each piece's bytes, by its stored path. */
  readonly bytes: ReadonlyMap<string, Uint8Array>;
  /** Every request for a piece so far, by its address. */
  readonly requested: () => string[];
  /** From now on, serves piece `at` of file `file` as `serving`. */
  serve(file: number, at: number, serving: Serving): void;
  /** Lets every held piece go: each is served whole. */
  release(): Promise<void>;
  /** Lets the piece held now go, served whole, and holds the next one still served as held. */
  releaseHeld(): Promise<void>;
}

/** A fake piece's bytes: `size` of them, made from `seed`, so every piece differs. */
const pieceBytes = (seed: number, size: number) => Uint8Array.from({ length: size }, (_, at) => (seed * 31 + at * 7) % 256);

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** The fake's stall time: short, so a test sees a stall. */
const stallSeconds = 2;

/**
 * Replaces `model-files.json` with one that lists the pieces of `files`, each given as the size
 * of each of its pieces, and serves each piece as its `Serving` says, at first whole. A file's
 * pieces differ from those of every other fake made with another `seed`.
 */
export async function fakeModelFiles(page: Page, files: readonly (readonly number[])[], seed = 1): Promise<FakeModel> {
  const fakes = await fakesOf(page);
  fakes.expected.add("fakeModelFiles");
  const bytes = new Map<string, Uint8Array>();
  const byAddress = new Map<string, Uint8Array>();
  const servings = new Map<string, Serving>();
  const listed = files.map((sizes, file) => {
    const pieces = sizes.map((size, at) => pieceBytes(seed * 100 + file * 10 + at, size));
    const hash = sha256(Buffer.concat(pieces));
    return {
      marker: `models/${hash}/stored`,
      pieces: pieces.map((piece, at) => {
        const listedPiece = { address: `/models/${hash}/${at}`, size: piece.length, sha256: sha256(piece), path: `models/${hash}/${at}` };
        bytes.set(listedPiece.path, piece);
        byAddress.set(listedPiece.address, piece);
        servings.set(listedPiece.address, "whole");
        return listedPiece;
      }),
    };
  });
  const model: ModelFiles = { stallSeconds, folder: "models", agreed: "models/agreed", files: listed };
  const requested: string[] = [];
  const held: (() => void)[] = [];

  async function servePiece(route: Route): Promise<void> {
    const { pathname } = new URL(route.request().url());
    requested.push(pathname);
    const whole = byAddress.get(pathname) ?? new Uint8Array();
    const serving = servings.get(pathname);
    if (serving === "stall") await new Promise((resolve) => setTimeout(resolve, (stallSeconds + 2) * 1000));
    if (serving === "held") await new Promise<void>((resolve) => held.push(resolve));
    const body = serving === "cut" ? whole.slice(0, whole.length / 2) : serving === "wrong-byte" ? Uint8Array.from(whole, (byte, at) => (at === 0 ? byte ^ 1 : byte)) : whole;
    // A stalled request was given up by the download worker before this answer.
    await route.fulfill({ contentType: "application/octet-stream", body: Buffer.from(body) }).catch(() => undefined);
  }

  await page.route("**/model-files.json", async (route) => {
    fakes.acted.set("fakeModelFiles", (fakes.acted.get("fakeModelFiles") ?? 0) + 1);
    await route.fulfill({ contentType: "application/json", body: JSON.stringify(model) });
  });
  await page.route("**/models/**", servePiece);
  return {
    files: model,
    bytes,
    requested: () => [...requested],
    serve: (file, at, serving) => {
      const address = listed[file]?.pieces[at]?.address;
      if (address === undefined) throw new Error(`The fake model has no piece ${at} in file ${file}`);
      servings.set(address, serving);
    },
    release: async () => {
      await expect.poll(() => held.length, { message: "fakeModelFiles was released holding no piece" }).toBeGreaterThan(0);
      for (const address of servings.keys()) if (servings.get(address) === "held") servings.set(address, "whole");
      for (const go of held.splice(0)) go();
    },
    releaseHeld: async () => {
      await expect.poll(() => held.length, { message: "fakeModelFiles was released holding no piece" }).toBeGreaterThan(0);
      for (const go of held.splice(0)) go();
    },
  };
}

/**
 * Refuses every request in `context` for a piece of the real model, which the preview server
 * serves from the data folder when it is there, and gives the addresses refused. A test's
 * `fakeModelFiles` answers its own pieces first, so only a download that fell through to the
 * real list is refused.
 */
export async function refuseRealModel(context: BrowserContext, appUrl: string): Promise<() => string[]> {
  const folders = new Set(modelSpec.files.map(({ sha256 }) => sha256));
  const base = new URL(modelSpec.base, appUrl).href;
  const isRealPiece = (url: URL) => url.href.startsWith(base) && folders.has(url.href.slice(base.length).split("/")[0] ?? "");
  const refused: string[] = [];
  await context.route(isRealPiece, async (route) => {
    refused.push(route.request().url());
    await route.abort();
  });
  return () => [...refused];
}

/** Runs `prelude` in the download worker from its next start, before its own script. */
async function beforeFetchWorker(page: Page, prelude: string): Promise<void> {
  await page.route("**/assets/fetchWorker-*.js", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: `${prelude}\n${await response.text()}` });
  });
}

/** Counts, from the download worker's next start, the stored model's checks it is asked for; the returned function reads the count. */
export async function countModelChecks(page: Page): Promise<() => number> {
  const fakes = await fakesOf(page);
  const prelude = sourceOf((scope: { addEventListener(type: "message", listener: (event: MessageEvent<unknown>) => void): void }, acted) => {
    scope.addEventListener("message", ({ data }) => {
      if (typeof data === "object" && data !== null && Reflect.get(data, "type") === "check") acted("countModelChecks");
    });
  });
  await beforeFetchWorker(page, prelude);
  return () => fakes.acted.get("countModelChecks") ?? 0;
}

/**
 * From the download worker's next start, each piece it fetches arrives in `parts` parts, `everyMs`
 * apart, as over a slow connection: the fetch is the worker's own, and only its body is slowed.
 */
export async function slowModelPieces(page: Page, parts: number, everyMs: number): Promise<void> {
  const fakes = await fakesOf(page);
  fakes.expected.add("slowModelPieces");
  const prelude = sourceOf(
    (scope: { fetch: typeof fetch }, acted, partsOf: number, apart: number) => {
      const fetchWhole = scope.fetch.bind(scope);
      scope.fetch = async (input, init) => {
        const response = await fetchWhole(input, init);
        if (!String(input).includes("/models/") || !response.ok) return response;
        acted("slowModelPieces");
        const bytes = new Uint8Array(await response.arrayBuffer());
        const size = Math.ceil(bytes.length / partsOf);
        let at = 0;
        const body = new ReadableStream<Uint8Array>({
          async pull(controller) {
            if (at > 0) await new Promise((resolve) => setTimeout(resolve, apart));
            if (at >= bytes.length) {
              controller.close();
              return;
            }
            controller.enqueue(bytes.slice(at, at + size));
            at += size;
          },
        });
        return new Response(body, { status: response.status, headers: response.headers });
      };
    },
    parts,
    everyMs,
  );
  await beforeFetchWorker(page, prelude);
}

/** From the download worker's next start, every write it makes fails as a full disk's does. */
export async function fillDiskForDownload(page: Page): Promise<void> {
  const fakes = await fakesOf(page);
  fakes.expected.add("fillDiskForDownload");
  const prelude = sourceOf((_: unknown, acted) => {
    FileSystemFileHandle.prototype.createWritable = async function () {
      acted("fillDiskForDownload");
      throw new DOMException("The disk is full", "QuotaExceededError");
    };
  });
  await beforeFetchWorker(page, prelude);
}

/** Fails the test if a fake on one of `context`'s pages changed no worker script, or never acted. */
export async function checkFakes(context: BrowserContext): Promise<void> {
  const problems: string[] = [];
  for (const [page, fakes] of installed) {
    if (page.context() !== context) continue;
    installed.delete(page);
    if (fakes.worker !== undefined && !fakes.served) problems.push("a fake of the PDF worker served no worker script");
    if (fakes.detection?.served === false) problems.push("the fake detection worker was never served");
    if (fakes.model?.served === 0) problems.push("the fake model worker was never served");
    if (fakes.ocr?.asked === true && fakes.ocr.served === 0) problems.push("the fake OCR engine was never served");
    const missing = () => [...fakes.expected].filter((key) => !fakes.acted.has(key));
    // A fake in the worker reports through the page, so its word can come a moment after the act.
    await expect.poll(() => missing(), { timeout: 2000 }).toEqual([]).catch(() => undefined);
    problems.push(...missing().map((key) => `${key} never acted`));
  }
  if (problems.length > 0) throw new Error(`The test's fakes did not do their job: ${problems.join("; ")}.`);
}

/** A word of a fixture's picture, as a leak entry's `words` gives it: in the picture's own pixels after T10's turn, with the edges between its letters when the entry gives them (T47). */
interface FixedWord {
  readonly text: string;
  readonly quad: readonly (readonly number[])[];
  readonly line: number;
  readonly edges?: readonly number[];
}

/**
 * What the fake engine does with one picture, named as a leak entry's `words` names it: its page,
 * counted from 1, and its place among the page's pictures. It gives `words`, or fails, holds its
 * answer until released, or never answers, as a page that ends the tab does.
 */
export interface FakeOcrPicture {
  readonly page: number;
  readonly picture: number;
  readonly words?: readonly FixedWord[];
  readonly does?: "fail" | "hold" | "end";
}

/**
 * The fake engine's table: its pictures, and how loading it goes: it loads, fails, holds until
 * released, or never ends, as an engine that ends the tab as it loads does. `asked: false` is for a
 * test in which the engine must not be asked for at all.
 */
export interface FakeOcrPlan {
  readonly pictures: readonly FakeOcrPicture[];
  readonly load?: "fail" | "hold" | "end";
  readonly asked?: false;
}

/** The fake engine module, run in the OCR worker in place of engine/ocr/ocrEngine.ts: P3's `load`, which reports each load and each read. */
function fakeEngineSource(plan: FakeOcrPlan): string {
  return `
const plan = ${JSON.stringify(plan)};
const acted = ${String(acted)};
let releases = [];
new BroadcastChannel("fakeOcrEngine").onmessage = () => {
  for (const go of releases.splice(0)) go();
};
const held = () => {
  acted("fakeOcrEngine held");
  return new Promise((resolve) => releases.push(resolve));
};
const never = () => new Promise(() => undefined);
export async function load() {
  acted("fakeOcrEngine load");
  if (plan.load === "fail") throw "engine-load";
  if (plan.load === "hold") await held();
  if (plan.load === "end") await never();
  return {
    stamp: { engine: "fake", detector: "", recognizer: "", maxSide: 3300 },
    async read(pixels, picture) {
      acted(\`fakeOcrEngine read \${picture.page + 1} \${picture.index}\`);
      acted(\`fakeOcrEngine pixels \${pixels.width}x\${pixels.height}\`);
      const entry = plan.pictures.find((each) => each.page === picture.page + 1 && each.picture === picture.index);
      if (entry?.does === "fail") throw new Error("The fake engine failed on this picture");
      if (entry?.does === "hold") await held();
      if (entry?.does === "end") await never();
      return (entry?.words ?? []).map((word) => ({ ...word, score: 0.99 }));
    },
  };
}
`;
}

/** The fake engine, as a test sees it: how often it loaded, which pictures it read, and the release of what it holds. */
export interface OcrFake {
  /** How many times the engine was loaded. */
  loads(): number;
  /** Each read, as "page picture", the page counted from 1, in order. */
  reads(): string[];
  /** The size of each read's pixels as the engine was handed them, as "width x height" without spaces, in order. */
  pixels(): string[];
  /** How many loads and reads the fake has held so far. */
  holds(): number;
  /** Releases a load or a read the fake holds, once it holds one. */
  release(): Promise<void>;
  /** Engines loaded from now on read `pictures` in place of the plan's: so a file added again is read another way. */
  fromNextLoad(pictures: readonly FakeOcrPicture[]): void;
}

/**
 * Serves a fake OCR engine in place of the engine's own file as the OCR worker imports it
 * (docs/designs/ocr-and-images.md, T45): the worker, its picture decoding and its layer step are
 * the ones that ship.
 */
export async function fakeOcrEngine(page: Page, plan: FakeOcrPlan): Promise<OcrFake> {
  const fakes = await fakesOf(page);
  if (fakes.ocr !== undefined) throw new Error("The OCR engine is already faked");
  const ocr = { served: 0, asked: plan.asked !== false };
  fakes.ocr = ocr;
  let body = fakeEngineSource(plan);
  await page.route("**/assets/ocrEngine-*.js", async (route) => {
    ocr.served += 1;
    await route.fulfill({ contentType: "text/javascript", headers: workerHeaders, body });
  });
  const logged = (prefix: string) => fakes.log.filter((key) => key.startsWith(prefix));
  // The holds released so far: a release lets go of every hold there is then.
  let released = 0;
  const holds = () => logged("fakeOcrEngine held").length;
  return {
    loads: () => logged("fakeOcrEngine load").length,
    reads: () => logged("fakeOcrEngine read ").map((key) => key.slice("fakeOcrEngine read ".length)),
    pixels: () => logged("fakeOcrEngine pixels ").map((key) => key.slice("fakeOcrEngine pixels ".length)),
    holds,
    release: async () => {
      await expect.poll(holds, { message: "fakeOcrEngine was released holding nothing" }).toBeGreaterThan(released);
      released = holds();
      await page.evaluate(() => new BroadcastChannel("fakeOcrEngine").postMessage("release"));
    },
    fromNextLoad(pictures) {
      body = fakeEngineSource({ ...plan, pictures });
    },
  };
}

/** `pictures` with each word of page `page`, counted from 1, read as `as` names it: so a test plants a value of its own in a fixture's words. */
export const readAs = (pictures: readonly FakeOcrPicture[], page: number, as: Readonly<Record<string, string>>): FakeOcrPicture[] =>
  pictures.map((picture) => (picture.page !== page ? picture : { ...picture, words: (picture.words ?? []).map((word) => ({ ...word, text: as[word.text] ?? word.text })) }));

/**
 * Holds the first OCR worker's answer to its layer step for as long as that worker lives: a worker
 * started after it answers as it ships. So a test catches a reading in its layer step. The returned
 * function waits until the answer is held.
 */
export async function holdOcrLayer(page: Page): Promise<() => Promise<void>> {
  const fakes = await fakesOf(page);
  fakes.expected.add("holdOcrLayer");
  const prelude = sourceOf((scope: { postMessage: (message: unknown, transfer?: Transferable[]) => void }, acted) => {
    const post = scope.postMessage.bind(scope);
    scope.postMessage = (message, transfer) => {
      if (typeof message === "object" && message !== null && Reflect.get(message, "type") === "layered") acted("holdOcrLayer");
      else post(message, transfer);
    };
  });
  let served = 0;
  await page.route("**/assets/ocrWorker-*.js", async (route) => {
    served += 1;
    const response = await route.fetch();
    await route.fulfill({ response, body: served === 1 ? `${prelude}\n${await response.text()}` : await response.text() });
  });
  return () => heldSomething(fakes, "holdOcrLayer");
}
