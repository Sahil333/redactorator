import { useState } from "react";
import type { DocumentHandle } from "../engine/api/state";
import { plural } from "./marks";
import { occurrenceOf, useOccurrence, type Message } from "./Notifications";

/** Counts the times `value`, false at first, has turned true. */
const useTurnedOn = (value: boolean): number => Math.ceil(useOccurrence(value) / 2);

interface CleanedFile {
  /** The open document's cleaned file, while it still matches what it was made from. */
  readonly output: DocumentHandle | undefined;
  /** Whether its pages are in front. */
  readonly shown: boolean;
  /** Whether a Download runs. */
  readonly saving: boolean;
}

/**
 * The line that `count` rows of the open document's findings review, ticked or not, are not
 * accepted yet: a new message for each cleaned file made, each time its pages come to the front
 * and each Download, also of a file already made (docs/designs/mark-during-review.md, section 5).
 * Findings that come only later bring none, as when Auto runs while a file made before it is still valid.
 */
export function useNotAccepted(count: number, { output, shown, saving }: CleanedFile): Message | undefined {
  const showings = useTurnedOn(shown);
  const downloads = useTurnedOn(saving);
  const file = output && `${occurrenceOf(output)}-${showings}-${downloads}`;
  // Whether rows were left as the file was made, shown or downloaded, and have been since.
  const [last, setLast] = useState<{ readonly file: string | undefined; readonly left: boolean }>({ file: undefined, left: false });
  // Out of date it is kept in mind: a file is the same one again once the mode is switched back.
  if (file === undefined) return undefined;
  const left = count > 0 && (last.left || last.file !== file);
  if (last.file !== file || last.left !== left) setLast({ file, left });
  if (!left) return undefined;
  const text = `${plural(count, "finding")} ${count === 1 ? "is" : "are"} not accepted yet.`;
  return { id: `not-accepted-${file}`, tone: "info", text, staysOnOpening: false };
}
