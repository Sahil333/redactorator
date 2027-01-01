import { useState } from "react";
import type { Engine } from "../engine/api/facade";
import type { ErrorCode } from "../engine/api/errors";
import type { EngineState, Problem } from "../engine/api/state";
import { errorText } from "./errors";
import { occurrenceOf } from "./Notifications";

/**
 * A problem the app found itself, and the engine's revision when it did. The newer of it and the
 * engine's problems shows. Without text it shows nothing over older engine problems, as a change
 * that succeeds clears them; `at` -1 leaves them shown.
 */
interface OwnProblem {
  readonly text: string | undefined;
  readonly at: number;
}

const noOwnProblem: OwnProblem = { text: undefined, at: -1 };

/** The engine's newest problems, when they are newer than the app's own and so are the ones shown. */
function enginesShown(state: EngineState | undefined, own: OwnProblem): readonly Problem[] | undefined {
  const problems = state?.problems ?? [];
  const newest = Math.max(-1, ...problems.map((problem) => problem.raisedAt));
  return own.at >= newest ? undefined : problems.filter((problem) => problem.raisedAt === newest);
}

/** The one problem slot the app shows, outside the worker's own error: the app's problem or the engine's. */
export function useProblem(engine: Engine | undefined) {
  const [own, setOwn] = useState<OwnProblem>(noOwnProblem);
  return {
    /** Shows `text`; undefined clears every problem shown so far. Stamped with the engine's revision now, not this render's. */
    raise: (text: string | undefined) => setOwn({ text, at: engine?.getState().revision ?? 0 }),
    /** Drops the app's own problem, leaving the engine's shown. */
    drop: () => setOwn(noOwnProblem),
    /** The newer of the app's own problem and the engine's newest, which are joined when raised together, each sentence once. */
    shown(state: EngineState | undefined): string | undefined {
      const engines = enginesShown(state, own);
      return engines === undefined ? own.text : [...new Set(engines.flatMap((problem) => errorText(problem.error) ?? []))].join(" ");
    },
    /** Names the problem shown: a new name each time a problem is raised, even one with the same words. */
    occurrence: (state: EngineState | undefined): string => occurrenceOf(enginesShown(state, own)?.[0] ?? own),
    /** Whether the problem shown is the engine's, with `code`. */
    shows: (state: EngineState | undefined, code: ErrorCode) => enginesShown(state, own)?.some(({ error }) => error.code === code) ?? false,
  };
}
