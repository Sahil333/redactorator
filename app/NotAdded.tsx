import type { ErrorCode, Refusal } from "../engine/api/errors";
import { MoreDocuments } from "./account/MoreDocuments";
import type { User } from "./account/state";
import { errorText } from "./errors";
import { occurrenceOf, type Message } from "./Notifications";

/** The reasons a free account's or a visitor's allowance gives for leaving a file out: not faults, so shown as notices. */
const allowanceCodes: ReadonlySet<ErrorCode> = new Set(["free-limit", "count-unreachable"]);

const filesNotAdded = (count: number) => (count === 1 ? "1 file not added" : `${count} files not added`);

/** The files left out for one reason, and their refusals. */
interface LeftOut {
  readonly code: ErrorCode;
  readonly reason: string | undefined;
  readonly files: readonly string[];
  readonly refusals: readonly Refusal[];
}

/** Up to this many files not added are named in the message itself; more go behind "Show files". */
const MOST_NAMED = 3;

/** How many files were left out and why, with their names, behind "Show files" when there are many, so a long list does not crowd the area. */
function NotAddedText({ code, reason, files }: Omit<LeftOut, "refusals">) {
  const names = (
    <ul className="flex max-h-40 flex-col gap-0.5 overflow-auto font-medium [overflow-wrap:anywhere]">
      {files.map((file, index) => (
        <li key={index}>{file}</li>
      ))}
    </ul>
  );
  return (
    <>
      <strong className="block font-semibold">{filesNotAdded(files.length)}</strong>
      {reason}
      {code === "free-limit" && (
        <>
          {" "}
          <MoreDocuments className="underline hover:text-ink-muted" />
        </>
      )}
      {files.length <= MOST_NAMED ? (
        <div className="mt-1">{names}</div>
      ) : (
        <details className="group mt-1">
          <summary className="min-h-6 w-fit cursor-pointer underline">
            <span className="group-open:hidden">Show files</span>
            <span className="hidden group-open:inline">Hide files</span>
          </summary>
          {names}
        </details>
      )}
    </>
  );
}

/**
 * DOC-4: the notification area's messages for the files the user chose that were not added, one
 * for each reason: a fault's as a failure, and the allowance's as a notice, after the faults. Each
 * stays until dismissed or until the next add replaces `refused`; dismissing one gives its
 * refusals to `onDismiss`, to be forgotten, so they do not show again with a later one. A visitor,
 * as `user` may be, is told of the limit in words of their own.
 */
export function notAddedMessages(user: User, refused: readonly Refusal[], onDismiss: (refusals: readonly Refusal[]) => void): readonly Message[] {
  const byReason = new Map<string, LeftOut>();
  for (const each of refused) {
    const reason = errorText(each.error, user.state === "visitor");
    // A code with no sentence is a reason of its own.
    const key = reason ?? each.error.code;
    const { files = [], refusals = [] } = byReason.get(key) ?? {};
    byReason.set(key, { code: each.error.code, reason, files: [...files, each.file], refusals: [...refusals, each] });
  }
  return [...byReason.values()]
    .toSorted((a, b) => Number(allowanceCodes.has(a.code)) - Number(allowanceCodes.has(b.code)))
    .map(({ refusals, ...leftOut }) => ({
      // Named by its latest refusal: a message is new when a file joins it, and the others keep their place.
      id: occurrenceOf(refusals.at(-1) ?? refusals),
      tone: allowanceCodes.has(leftOut.code) ? "info" : "failure",
      text: <NotAddedText {...leftOut} />,
      staysOnOpening: true,
      onDismiss: () => onDismiss(refusals),
    }));
}
