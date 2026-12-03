import type { RestoreRecord } from "../model/restore";
import type { FileNumber } from "../pdf-protocol/messages";
import { fail, post } from "./messages";
import { restorePdf } from "./restore";
import { keepRestored } from "./state";

/** Restores the AI's PDF in `bytes`, which are transferred, and answers `restored`, or the refusal. */
export function restoreFile(file: FileNumber, bytes: ArrayBuffer, records: readonly RestoreRecord[]): void {
  const restored = restorePdf(new Uint8Array(bytes), records);
  if ("code" in restored) {
    fail(file, restored.code, restored.message);
    return;
  }
  keepRestored(file, restored.document);
  const { buffer } = restored.bytes;
  post({ type: "restored", file, bytes: buffer, pages: restored.pages, count: restored.count }, [buffer]);
}
