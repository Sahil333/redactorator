// What the engine core asks of its host, so the core never names a platform's API.
import type { DocumentId } from "../model/project";

/**
 * The one-writer lock on each project. It keeps out holders in the same lock domain only (in a
 * browser, one profile and site), and is not re-entrant.
 */
export interface LockPort {
  /** Holds the project's lock, or resolves to undefined when another holder has it. */
  acquire(projectId: string): Promise<LockHold | undefined>;
}

/** A held lock, let go on `release` or when its holder dies. */
export interface LockHold {
  release(): void;
}

/**
 * The account's allowance of documents (docs/designs/accounts-and-offline.md, section 8). A paid
 * account's is "unlimited" and claims every id; a free account's claim is counted by the server.
 */
export interface AllowancePort {
  /** How many more documents the account may add, as last known. */
  budget(): number | "unlimited";
  /** The ids the account may add, as the server granted them; "unreachable" when no answer came. */
  claim(ids: readonly DocumentId[], allOrNothing: boolean): Promise<readonly DocumentId[] | "unreachable">;
}

/** Messages to and from one worker the host started. It carries them without reading them. */
export interface WorkerChannel {
  post(message: unknown, transfer?: ArrayBuffer[]): void;
  onMessage(listener: (data: unknown) => void): void;
  /** A message arrived that could not be read. */
  onMessageError(listener: () => void): void;
  /** The worker failed, or could not start. */
  onError(listener: () => void): void;
  terminate(): void;
}
