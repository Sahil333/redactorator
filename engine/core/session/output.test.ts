import { describe, expect, test } from "vitest";
import type { DocumentHandle } from "../../api/state";
import { noFindings } from "../../model/check";
import { isPageIndex, isPoints } from "../../model/geometry";
import { defaultSettings, newDocumentId, type Project, type ProjectDocument } from "../../model/project";
import { emptyTable, isStandIn } from "../../model/standIns";
import type { SessionChange } from "./changes";
import { sessionState } from "./selectors";
import { firstParts, session } from "./slices";

const document = (file: string): ProjectDocument => ({ id: newDocumentId(), file, sha256: "00", pages: 1, marks: [], shown: [], removedSeen: [], rejected: [], visible: [], oneValues: [], versions: [] });

/** The approval of `approved` in `project` landing, with nothing else changed. */
const approval = (project: Project, approved: ProjectDocument): SessionChange => ({
  type: "approved",
  document: approved.id,
  from: project,
  planned: approved,
  hidden: project.hidden,
  version: { number: 1, folder: "v1", approved: "2026-12-25T00:00:00.000Z", files: [] },
});

/** The Session's published state after `changes`, with the PDF worker ready. */
function after(project: Project, changes: readonly SessionChange[]) {
  const parts = changes.reduce(session, firstParts(project, emptyTable, []));
  return sessionState({ worker: { status: "ready" }, settings: { ...defaultSettings, auto: "patterns" }, model: { is: "absent", agreed: false }, parts }, "folder");
}

describe("the output", () => {
  const shown = document("shown.pdf");
  const other = document("other.pdf");
  const project: Project = { id: "p", name: "Letters", created: "2026-11-24T00:00:00.000Z", archived: false, documents: [shown, other], hidden: [] };
  const [index, width, height] = [0, 612, 792];
  if (!isPageIndex(index) || !isPoints(width) || !isPoints(height)) throw new Error("A bad page");
  const handle: DocumentHandle = { document: shown.id, pages: [{ index, width, height }] };
  const showing: readonly SessionChange[] = [
    { type: "opening", document: shown.id },
    { type: "opened", handle },
    { type: "applyStarted" },
    { type: "applied", tag: { document: shown.id, edits: 0, reviewed: 0, appearance: defaultSettings.appearance, mode: "redact", revision: 0, merges: [] }, bytes: new Uint8Array(), shown: handle, marks: [], written: [], warnings: noFindings },
  ];
  const pseudonymised: readonly SessionChange[] = [
    { type: "modeSet", mode: "pseudonymise" },
    ...showing.slice(0, 3),
    { type: "applied", tag: { document: shown.id, edits: 0, reviewed: 0, appearance: defaultSettings.appearance, mode: "pseudonymise", revision: 0, merges: [] }, bytes: new Uint8Array(), shown: handle, marks: [], written: [], warnings: noFindings },
  ];
  const standIn = "PERSON_1";
  if (!isStandIn(standIn)) throw new Error("Not a stand-in");
  const newRecord: SessionChange = { type: "standInsGiven", table: { given: [{ standIn, type: "person", key: "jane roe", text: "Jane Roe" }], links: [] }, found: new Map() };

  test("is dropped when its own document is approved, which may hide more places of its values", () => {
    expect(after(project, showing).output).toBe(handle);
    expect(after(project, [...showing, approval(project, shown)]).output).toBeUndefined();
  });

  test("stays when another document is approved, which changes no other document", () => {
    expect(after(project, [...showing, approval(project, other)]).output).toBe(handle);
  });

  test("is out of date once the mode changes, in both directions, and the mode is published", () => {
    const toPseudonymise = after(project, [...showing, { type: "modeSet", mode: "pseudonymise" }]);
    expect([toPseudonymise.mode, toPseudonymise.output]).toEqual(["pseudonymise", undefined]);
    const toRedact = after(project, [...pseudonymised, { type: "modeSet", mode: "redact" }]);
    expect([toRedact.mode, toRedact.output]).toEqual(["redact", undefined]);
    expect(after(project, pseudonymised)).toMatchObject({ mode: "pseudonymise", output: handle, writtenStandIns: [] });
  });

  test("is out of date after a new record only in Pseudonymise", () => {
    expect(after(project, [...showing, newRecord]).output).toBe(handle);
    expect(after(project, [...pseudonymised, newRecord]).output).toBeUndefined();
  });

  test("is out of date once a tick, or the undo of one, or the end of a stage changed what the findings hide, and not for a page read", () => {
    const opened = { type: "findingsOpened", document: shown.id, stage: "model", run: "r", hits: [], text: { pages: [], chars: new Map(), others: () => [] }, notSearched: [], changes: new Map(), findings: [] } as const;
    const ticked: SessionChange = { type: "findingChanged", document: shown.id, changed: [{ stage: "model", keys: ["jane"], change: { ticked: false } }], step: { kind: "review", change: "unticked", key: "jane", text: "Jane" } };
    const readOn: SessionChange[] = [...showing, opened, opened];
    expect(after(project, readOn).output).toBe(handle);
    expect(after(project, [...readOn, ticked]).output).toBeUndefined();
    expect(after(project, [...readOn, { ...opened, ended: "finished" }]).output).toBeUndefined();
    const [apply, applied] = showing.slice(2);
    if (apply === undefined || applied?.type !== "applied") throw new Error("No file");
    const made = [opened, ticked, apply, { ...applied, tag: { ...applied.tag, reviewed: 1 } }] as const;
    expect(after(project, [...showing, ...made]).output).toBe(handle);
    expect(after(project, [...showing, ...made, { type: "reviewUndo", document: shown.id }]).output).toBeUndefined();
  });

  test("brings what the check found, which stays with the document when its file goes out of date, until the next file replaces it or the document goes", () => {
    const at = 0;
    if (!isPageIndex(at)) throw new Error("A bad page");
    const warnings = { findings: [{ code: "partly-covered-drawing" as const, page: at }], more: 2 };
    const warned: SessionChange = { type: "applied", tag: { document: shown.id, edits: 0, reviewed: 0, appearance: defaultSettings.appearance, mode: "redact", revision: 0, merges: [] }, bytes: new Uint8Array(), shown: handle, marks: [], written: [], warnings };
    const written = [...showing.slice(0, 3), warned];
    expect(after(project, written).warnings).toEqual(new Map([[shown.id, { mode: "redact", ...warnings }]]));
    const outOfDate = after(project, [...written, { type: "modeSet", mode: "pseudonymise" }]);
    expect(outOfDate.output).toBeUndefined();
    expect(outOfDate.warnings.get(shown.id)).toEqual({ mode: "redact", ...warnings });
    expect(after(project, [...written, { type: "applyStarted" }, showing[3] ?? warned]).warnings).toEqual(new Map());
    const removed: SessionChange = { type: "documentRemoved", document: shown.id, held: { sha256: shown.sha256, id: shown.id } };
    expect(after(project, [...written, removed]).warnings).toEqual(new Map());
  });
});
