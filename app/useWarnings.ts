import { useState } from "react";
import type { SessionState } from "../engine/api/state";
import type { FileWarnings } from "../engine/model/check";
import type { DocumentId } from "../engine/model/project";
import { moreWarningsText, warningText } from "./errors";
import { occurrenceOf, type Message } from "./Notifications";
import type { CheckedPlace } from "./PageView";

/**
 * The warnings of the check on the last file written for `document` (docs/designs/warn-never-refuse.md):
 * a message for each finding, and one for those past the cap, and the places of those not dismissed,
 * to highlight. Each stays with its document until a file is written again, which brings new ones,
 * or until it is dismissed, which puts away its highlight too.
 */
export const useWarnings = (warnings: SessionState["warnings"], document: DocumentId | undefined, isText: boolean) => useFileWarnings(document === undefined ? undefined : warnings.get(document), isText);

/** The messages and places of one file's warnings, as `useWarnings` gives them: a version's file downloaded has its own. */
export function useFileWarnings(file: FileWarnings | undefined, isText: boolean) {
  const [dismissed, setDismissed] = useState<ReadonlySet<object>>(() => new Set());
  const dismiss = (item: object) => setDismissed((now) => new Set(now).add(item));
  if (file === undefined) return { messages: [], places: [] };
  const findings = file.findings.filter((finding) => !dismissed.has(finding));
  const warning = (item: object, text: string): Message => ({ id: occurrenceOf(item), tone: "warning", text, staysOnOpening: true, onDismiss: () => dismiss(item) });
  const messages = findings.map((finding) => warning(finding, warningText(finding, file.mode, isText)));
  if (file.more > 0 && !dismissed.has(file)) messages.push(warning(file, moreWarningsText(file.more)));
  const places = findings.flatMap(({ page, boxes }): CheckedPlace[] => (page === undefined || boxes === undefined ? [] : [{ kind: "warned", page, boxes }]));
  return { messages, places };
}
