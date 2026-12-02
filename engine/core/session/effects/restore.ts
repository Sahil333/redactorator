// Restore of text (docs/designs/pseudonyms-and-restore.md, Technical Plan, section 7): the stand-ins
// of a reply are replaced with what the table's records stood for. Nothing of the reply or the
// result is kept, dispatched or saved.
import type { Result } from "../../../api/errors";
import type { Session } from "../../../api/facade";
import { restoreText } from "../../../model/restore";
import type { SessionView } from "../gate";

/** `session.restore`, behind the gate, which refuses it while the table can't be read. */
export function restoreOf(allowed: (command: "restore") => Result<SessionView>): Session["restore"] {
  return {
    text(source) {
      const at = allowed("restore");
      if (!at.ok) return at;
      const { table } = at.value.parts.standIns;
      // Every stand-in ever given restores, also those no longer in use.
      return table === "unreadable" ? { ok: false, error: { code: "stand-ins-unreadable" } } : { ok: true, value: restoreText(source, table.given) };
    },
  };
}
