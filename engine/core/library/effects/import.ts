import type { EngineError, ErrorCode, Result } from "../../../api/errors";
import { READER_TAG } from "../../../pdf-protocol/messages";
import type { Store } from "../../../storage/store";
import { allowedClaimed } from "../../claim";
import { importProject } from "../../stored/projects";
import type { LibraryHost } from "../host";
import { refresh } from "./refresh";

const notImported: Record<Extract<NonNullable<Awaited<ReturnType<typeof importProject>>>, string>, ErrorCode> = {
  projects: "import-projects",
  missing: "import-missing",
  damaged: "import-damaged",
  newer: "import-newer",
  "count-unreachable": "count-unreachable",
};

/** Copies the project folder `from` into `into`, once the allowance grants its documents, then lists the projects again. */
export async function importInto(host: LibraryHost, from: Store, into: Store): Promise<Result<void>> {
  let error: EngineError | undefined;
  try {
    const why = await importProject(from, into, READER_TAG, allowedClaimed(host.allowance));
    if (typeof why === "string") error = { code: notImported[why] };
    else if (why !== undefined) error = { code: "import-over-limit", data: { needed: why.needed, left: why.left } };
  } catch {
    error = { code: "import-failed" };
  }
  if (error === undefined) host.dispatch({ type: "imported" });
  await refresh(host);
  return error === undefined ? { ok: true, value: undefined } : { ok: false, error };
}
