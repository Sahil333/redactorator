// Restore (docs/designs/pseudonyms-and-restore.md, Technical Plan, section 7): the stand-ins of a
// reply, or of a PDF the AI made, are replaced with what the table's records stood for. Nothing of the
// reply or the result is kept in the state, dispatched or saved; a restored PDF stays open in the
// restore worker, for its pages to be drawn, until it is closed.
import type { Result } from "../../../api/errors";
import type { Session } from "../../../api/facade";
import { restoring, sharedValues } from "../../../model/acrossFiles";
import { restoreText, type RestoreRecord } from "../../../model/restore";
import type { RestoreClient } from "../../restore-client/client";
import type { SessionView } from "../gate";

type Allowed = (command: "restore" | "query") => Result<SessionView>;

/** Every record of the table, as restore reads them, or the refusal while the table can't be read. */
function recordsOf(allowed: Allowed): Result<readonly RestoreRecord[]> {
  const at = allowed("restore");
  if (!at.ok) return at;
  const { table } = at.value.parts.standIns;
  // Every stand-in ever given restores, also those no longer in use; one of a merge to its main spelling.
  return table === "unreadable" ? { ok: false, error: { code: "stand-ins-unreadable" } } : { ok: true, value: restoring(table, sharedValues(at.value.parts.record.present.project)) };
}

/** `session.restore`, behind the gate, which refuses a restore while the table can't be read. */
export function restoreOf(allowed: Allowed, client: RestoreClient): Session["restore"] {
  return {
    text(source) {
      const records = recordsOf(allowed);
      return records.ok ? { ok: true, value: restoreText(source, records.value) } : records;
    },
    async pdf(bytes) {
      const records = recordsOf(allowed);
      if (!records.ok) return records;
      const restored = await client.restore(bytes, records.value);
      return "code" in restored ? { ok: false, error: restored } : { ok: true, value: restored };
    },
    async page(id, page, scale) {
      const at = allowed("query");
      if (!at.ok) return at;
      const pixels = await client.page(id, page, scale);
      return "code" in pixels ? { ok: false, error: pixels } : { ok: true, value: pixels };
    },
    close(id) {
      client.close(id);
    },
  };
}
