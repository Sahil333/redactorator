import type { AllowancePort, IncomingFile } from "../../api/facade";
import type { EngineState } from "../../api/state";
import type { Intake, OnDocument } from "../intake";
import type { LockPort } from "../ports";
import type { OpenSession, SessionHost } from "../session/facade";
import type { LibraryChange } from "./changes";
import type { LibraryParts } from "./slices";

/** What the Library's gate and effects read. */
export interface LibraryView {
  readonly library: LibraryParts;
  readonly worker: EngineState["worker"];
  readonly session: OpenSession | undefined;
}

/**
 * What the engine root gives the Library: its part of the state, the root dispatcher, the lock,
 * the account's allowance, intake over the PDF worker within the allowance's budget, and what a
 * Session it opens is given.
 */
export interface LibraryHost {
  state(): LibraryView;
  dispatch(change: LibraryChange, ...effects: (() => void)[]): void;
  readonly lock: LockPort;
  readonly allowance: AllowancePort;
  intake(files: readonly IncomingFile[], onDocument: OnDocument): Promise<Intake>;
  readonly session: SessionHost;
}
