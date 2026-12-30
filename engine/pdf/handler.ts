import type { Pixels } from "../model/document";
import type { AttemptNumber, FileNumber, PreparationNumber } from "../pdf-protocol/messages";
import { parsePdfRequest } from "../pdf-protocol/parse";
import { apply, show } from "./apply";
import { cutWebpProfile } from "./imageData";
import { match } from "./match";
import { fail, post } from "./messages";
import { prepareFile } from "./prepareFile";
import { encodeOutput, render, renderRestored } from "./render";
import { restoreFile } from "./restoreFile";
import { closeRestored, open } from "./state";
import { text } from "./text";
import { tryPassword } from "./tryPassword";
import { unlock } from "./unlock";
import { wrap } from "./wrap";

/** Answers one request from the engine. Synchronous, so replies leave in the order requests came. */
export function handle(data: unknown): void {
  const request = parsePdfRequest(data);
  if (request === undefined) {
    post({
      type: "error",
      file: undefined,
      error: { code: "bad-message", message: "The engine got a message it does not know. Reload the page to try again." },
    });
    return;
  }
  switch (request.type) {
    case "prepare":
      prepareFile(request.preparation, request.bytes);
      break;
    case "wrap":
      wrapImage(request.preparation, request.image);
      break;
    case "tryPassword":
      post({ type: "tried", attempt: request.attempt, answer: tryPassword(request.bytes, request.password) });
      break;
    case "unlock":
      unlockFile(request.attempt, request.bytes, request.password);
      break;
    case "match":
      match(request.match, request.keys, request.documents);
      break;
    case "open":
      open(request.file, request.bytes, request.ocr);
      break;
    case "render":
      render(request.file, request.source, request.page, request.scale);
      break;
    case "text":
      text(request.file, request.page);
      break;
    case "apply":
      apply(request.file, request.edits, request.appearance, request.hadLayer);
      break;
    case "show":
      show(request.file, request.bytes);
      break;
    case "encode":
      encodeOutput(request.file, request.format);
      break;
    case "cutProfile":
      cutProfile(request.file, request.bytes);
      break;
    case "restore":
      restoreFile(request.file, request.bytes, request.records);
      break;
    case "restorePage":
      renderRestored(request.file, request.page, request.scale);
      break;
    case "restoreClose":
      closeRestored(request.file);
      break;
  }
}

/** Sends the file without its password, or that it could not be made. */
function unlockFile(attempt: AttemptNumber, bytes: ArrayBuffer, password: string): void {
  const unlocked = unlock(bytes, password);
  if (unlocked === "unlock-failed") post({ type: "not-unlocked", attempt, error: { code: unlocked } });
  else post({ type: "unlocked", attempt, bytes: unlocked.buffer }, [unlocked.buffer]);
}

/** Wraps an image file's pixels as a one-page PDF and prepares it; a picture MuPDF can't take is refused as one it can't prepare. */
function wrapImage(preparation: PreparationNumber, image: Pixels): void {
  let wrapped: Uint8Array<ArrayBuffer>;
  try {
    wrapped = wrap(image);
  } catch {
    post({ type: "refused", preparation, error: { code: "prepare-failed" } });
    return;
  }
  prepareFile(preparation, wrapped.buffer);
}

/** A WebP file the app wrote, without the colour profile Chrome's encoder adds; one that can't be walked fails the apply. */
function cutProfile(file: FileNumber, bytes: ArrayBuffer): void {
  const cut = cutWebpProfile(new Uint8Array(bytes));
  if (cut === undefined) fail(file, "apply-failed");
  else post({ type: "cut", file, bytes: cut.buffer }, [cut.buffer]);
}
