import type { Result } from "../../../api/errors";
import type { Session } from "../../../api/facade";
import { projectName } from "../../../model/project";
import type { SessionChange } from "../changes";
import type { SessionView } from "../gate";

/** What saving the choices or the name uses: the Session's gate, and how a change to the project record lands. */
interface RecordHost {
  allowed(command: "record"): Result<SessionView>;
  /** Dispatches a change to the project record, which saves it. */
  change(change: SessionChange): void;
}

/** What Auto looks for in the project, behind the gate. Saving it is not undone, and puts no document back in review. */
export function choicesCommandsOf({ allowed, change }: RecordHost): Session["choices"] {
  return {
    save(choices) {
      const at = allowed("record");
      if (!at.ok) return at;
      change({ type: "choicesSaved", choices });
      return { ok: true, value: undefined };
    },
  };
}

/** The open project's name, behind the gate. A rename is not undone, and puts no document back in review. */
export function projectOf({ allowed, change }: RecordHost): Session["project"] {
  return {
    rename(typed) {
      const at = allowed("record");
      if (!at.ok) return at;
      const name = projectName(typed);
      if (name === undefined) return { ok: false, error: { code: "empty-name" } };
      change({ type: "projectRenamed", name });
      return { ok: true, value: undefined };
    },
  };
}
