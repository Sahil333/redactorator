import { useState } from "react";
import type { Session } from "../engine/api/facade";
import type { SessionState, WaitingFile } from "../engine/api/state";
import type { DocumentId } from "../engine/model/project";
import { useSignedIn } from "./account/AccountGate";
import { countLimit } from "./account/steps";
import { passwordProblem, passwordWarnings } from "./errors";

/** What the last password came to, until the user does the next thing. */
interface Outcome {
  /** The file the warnings are about; absent for those about others of the files a password was tried on. */
  readonly file?: DocumentId;
  /** How many files it added. */
  readonly added: number;
  /** What to say of the others, a sentence each. */
  readonly warnings: readonly string[];
}

/** The passwords of the files that need one: which files can be given one, what the last came to, and what tries one. */
export interface Passwords {
  /** The documents a free account or a visitor may add are used up. */
  readonly limit: boolean;
  /** Whether a password may be typed for the file: while the account may add documents, and after that for one removed from the project before, which is counted already. */
  isOpen(file: WaitingFile): boolean;
  readonly trying: boolean;
  readonly outcome: Outcome | undefined;
  /** Tries the password on `file`, or for it on every file that needs one; whether it opened a file, once its add has ended. */
  tryPassword(password: string, file: DocumentId, every: boolean): Promise<boolean>;
  /** Takes the last password's messages away. */
  clear(): void;
}

/** Typing the passwords of the project's locked files (docs/designs/password-protected-pdfs.md, section 9). Files a password opened get no tab, so the focus stays in the list. */
export function usePasswords(session: Session, { project }: Pick<SessionState, "project">): Passwords {
  const { user } = useSignedIn();
  const [trying, setTrying] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | undefined>(undefined);
  const limit = user.state !== "paid" && user.remaining === 0;
  const removed = new Set(project.held?.map(({ id }) => id));

  async function tryPassword(password: string, file: DocumentId, every: boolean): Promise<boolean> {
    setOutcome(undefined);
    setTrying(true);
    const tried = await session.waiting.unlock(password, every ? undefined : file);
    setTrying(false);
    if (!tried.ok) {
      // For work under way the field says itself why it waits.
      const problem = passwordProblem(tried.error);
      if (problem !== undefined) setOutcome({ file, added: 0, warnings: [problem] });
      return false;
    }
    const { added, refused } = tried.value;
    countLimit(user, refused.map(({ error }) => error));
    const isWrong = added.length === 0 && refused.length === 0;
    setOutcome({ ...((isWrong || !every) && { file }), added: added.length, warnings: isWrong ? [every ? "That password opened no files." : "Wrong password"] : passwordWarnings(refused, user.state === "visitor") });
    // A damaged copy is refused before any password is tried on it.
    return added.length > 0 || refused.some(({ error }) => error.code !== "unreadable-file");
  }

  return { limit, isOpen: ({ id, state }) => state === "needs-password" && (!limit || removed.has(id)), trying, outcome, tryPassword, clear: () => setOutcome(undefined) };
}
