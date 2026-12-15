import { parsePdfRequest } from "../pdf-protocol/parse";
import { apply, show } from "./apply";
import { match } from "./match";
import { post } from "./messages";
import { prepareFile } from "./prepareFile";
import { render, renderRestored } from "./render";
import { restoreFile } from "./restoreFile";
import { closeRestored, open } from "./state";
import { text } from "./text";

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
