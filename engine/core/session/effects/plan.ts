// Approving a document (docs/designs/phased-workbench.md, section 7): the hold, its findings settled
// and the list completed, the plan, the dialog with the redacted file written behind it, and the commit that makes the
// version exist. The workers' code does not change.
import type { Result } from "../../../api/errors";
import type { Session } from "../../../api/facade";
import type { ApprovalPlan } from "../../../api/state";
import type { Appearance, Reading, RemovalKind } from "../../../model/document";
import type { Mark } from "../../../model/marks";
import { holdsApproval, proposalsOf, standingOf, valuesAsked, type Proposal } from "../../../model/proposals";
import { emptyStart, everyDocument, joined, type DocumentId, type Project, type ProjectDocument, type Version, type VersionFile } from "../../../model/project";
import type { Stage } from "../../../model/detection";
import { approve, keysToFind, type Approval, type TextPlace } from "../../../model/spread";
import { sharedValues } from "../../../model/acrossFiles";
import { changesSince, namesVersion, nextNumber, withVersion, type VersionFacts } from "../../../model/versions";
import { READER_TAG } from "../../../pdf-protocol/messages";
import { versionJson } from "../../formats/versions";
import type { PdfClient } from "../../pdf-client/client";
import type { ImageCodec, LoadRuler } from "../../ports";
import { everyFindingsFile } from "../../stored/findings";
import { recordsIn, storedRecord } from "../../stored/projects";
import { drawnName, factsPath, keep, keptName, readFacts, versionFolder } from "../../stored/versions";
import type { SessionChange } from "../changes";
import type { SessionView } from "../gate";
import { settledDocument, settledOn } from "../settled";
import { writeFile, type WrittenFile } from "./apply";
import { documentReadings, findPlaces, type ReadingSource } from "./readings";

/** What approving uses: the Session's state and gate, its project's readings and the PDF worker, how changes land, the save queue's commit, and the build's name. */
interface ApprovalHost {
  readonly source: ReadingSource & { readonly client: Pick<PdfClient, "match" | "apply" | "encode" | "cutProfile"> };
  readonly codec: ImageCodec;
  readonly ruler: LoadRuler;
  view(): SessionView | undefined;
  allowed(command: "approve" | "confirm", document?: DocumentId): Result<SessionView>;
  dispatch(change: SessionChange, ...effects: (() => void)[]): void;
  /** Dispatches a change to the project record, which saves it. */
  change(change: SessionChange): void;
  /** Drops the findings of `stages`, which no longer read in the document's text, with their notice. */
  unreadable(document: DocumentId, stages: readonly Stage[]): void;
  /** Records what the approval's own search found, in every document, for the proposals. */
  searched(from: Project, to: Project, readings: ReadonlyMap<DocumentId, Reading>, places: readonly TextPlace[]): void;
  /** The save queue's one write that makes a version exist. */
  commit(make: (latest: Project) => Project | undefined, landed: (project: Project) => void): Promise<"landed" | "failed" | "refused">;
  /** Writes or removes a file through the save queue. */
  file(path: string, content: string | undefined): void;
  readonly build: string;
}

const failed: Result<never> = { ok: false, error: { code: "approval-failed" } };
const noPlan: Result<never> = { ok: false, error: { code: "no-plan" } };
const saveFailed: Result<never> = { ok: false, error: { code: "save-failed" } };
const proposalsOpen: Result<never> = { ok: false, error: { code: "proposals-open" } };
const dropped: Result<never> = { ok: false, error: { code: "findings-dropped" } };

/**
 * What the approval's own search found: the record with the document's findings settled, `base`; the
 * readings, where the values stand in their text, and the approval worked out from them all.
 */
interface Worked {
  readonly base: Project;
  readonly readings: ReadonlyMap<DocumentId, Reading>;
  readonly places: readonly TextPlace[];
  readonly approval: Approval | undefined;
}

/** The proposals of `document` in `project`, as `worked` found where the values stand in it. */
function proposalsAt(project: Project, document: ProjectDocument, { readings, places }: Pick<Worked, "readings" | "places">): Proposal[] {
  const reading = readings.get(document.id);
  return reading === undefined ? [] : proposalsOf(project, document, standingOf(document.id, reading, project.hidden, places));
}

/** The other documents that will ask about a value `approval` makes `id` hide: each has a proposal of one of them, its own ticked findings hidden. */
function asking({ parts }: SessionView, { project }: Approval, id: DocumentId, worked: Worked): DocumentId[] {
  const own = new Set(project.hidden.filter(({ hiddenBy }) => hiddenBy.includes(id)).map(({ key }) => key));
  return joined(project)
    .filter((document) => document.id !== id && valuesAsked(proposalsAt(project, settledDocument(parts, document, project), worked)).some(({ key }) => own.has(key)))
    .map((document) => document.id);
}

const documentIn = (project: Project, id: DocumentId) => everyDocument(project).find((document) => document.id === id);

/** One approval while its dialog is open: what it lands, and the file written for it once it is. */
interface Open {
  readonly from: Project;
  readonly planned: ProjectDocument;
  readonly project: Project;
  readonly number: number;
  /** The new version folder's name. */
  readonly folder: string;
  readonly appearance: Appearance;
  /** Every kind of content preparing the document removed, for `version.json`. */
  readonly removed: readonly RemovalKind[];
  written?: WrittenFile;
  cancelled?: true;
  /** The confirm under way, which a second press joins. */
  confirming?: Promise<Result<number>>;
}

/**
 * Approving a document. `plan` holds the project (every command that changes it or its findings is
 * refused as `busy-approving` until the end), settles the document's findings on its text, searches
 * every document again, refuses while that finds a proposal the document must answer, works out the plan (`approve`), and opens the dialog,
 * while the PDF worker writes and checks the redacted file from the planned marks, after the
 * preview's output is dropped. Nothing of it lands before the commit, so `cancel` leaves the
 * findings, their ticks and undo as they were. `confirm` keeps the files and `version.json` in a new folder, each
 * read back, then has the save queue write the project record, the plan applied to the record as it
 * is then: that write makes the version exist. `cancel` works until it begins. A folder is removed
 * only once the record is known not to have landed. `settled` resolves once no plan is being worked
 * out and no confirm is under way; `closing` cancels a dialog that waits, then waits for a confirm.
 */
export function approvalOf(host: ApprovalHost): Session["approval"] & { settled(): Promise<unknown>; closing(): Promise<unknown> } {
  const { source, view, allowed, dispatch, searched } = host;
  let plans = 0;
  let underWay: Promise<unknown> = Promise.resolve();
  const open = new Map<number, Open>();

  /** What approving `document` comes to, or the stages whose findings no longer read in its text. */
  async function work({ parts }: SessionView, document: DocumentId, removed: readonly RemovalKind[]): Promise<Worked | { readonly unreadable: readonly Stage[] }> {
    const from = parts.record.present.project;
    const readings = await documentReadings(source, joined(from));
    const record = documentIn(from, document);
    const reading = readings.get(document);
    if (record === undefined || reading === undefined) return { base: from, readings, places: [], approval: undefined };
    const open = settledOn(parts, record, reading.texts);
    if (open !== undefined && open.settled.unreadable.length > 0) return { unreadable: open.settled.unreadable };
    const base = open === undefined ? from : { ...from, documents: everyDocument(from).map((each) => (each.id === document ? open.document : each)) };
    const read = [...readings].map(([id, { texts }]) => ({ id, texts }));
    const places = await findPlaces(source.client, keysToFind(base, document), read);
    const lost = new Set(parts.documents.get(document)?.lost);
    return { base, readings, places, approval: approve(base, document, readings, places, removed, lost) };
  }

  /** Writes the plan's redacted file behind the dialog; an answer that comes once the plan is gone is dropped. */
  async function write(planId: number, at: Open) {
    dispatch({ type: "outputDropped" });
    const file = await writeFile({ source, client: source.client, codec: host.codec, ruler: host.ruler }, at.planned, { marks: at.planned.marks }, at.appearance).catch(
      (): Result<never> => ({ ok: false, error: { code: "apply-failed" } }),
    );
    if (view()?.parts.approval?.plan.planId !== planId) return;
    if (!file.ok) {
      dispatch({ type: "approvalFile", planId, file: { state: "failed", error: file.error } });
      return;
    }
    at.written = file.value;
    dispatch({ type: "approvalFile", planId, file: { state: "ready", warnings: file.value.warnings } });
  }

  async function run(at: SessionView, document: DocumentId, removed: readonly RemovalKind[], planId: number): Promise<Result<{ readonly planId: number }>> {
    const from = at.parts.record.present.project;
    const worked = await work(at, document, removed).catch(() => undefined);
    if (worked !== undefined && "unreadable" in worked) {
      dispatch({ type: "approvalCancelled" });
      host.unreadable(document, worked.unreadable);
      return dropped;
    }
    const approval = worked?.approval;
    const before = worked && documentIn(worked.base, document);
    const after = approval && documentIn(approval.project, document);
    if (worked === undefined || approval === undefined || before === undefined || after === undefined || view()?.parts.record.present.project !== from) {
      dispatch({ type: "approvalFailed" });
      return failed;
    }
    searched(from, approval.project, worked.readings, worked.places);
    if (holdsApproval(proposalsAt(worked.base, before, worked))) {
      dispatch({ type: "approvalCancelled" });
      return proposalsOpen;
    }
    const number = nextNumber(before);
    const changes = changesSince(before.draft?.start ?? emptyStart, { marks: after.marks, oneValues: sharedValues(from, after) }, worked.readings.get(document)?.texts ?? [], before.versions.length === 0);
    const plan: ApprovalPlan = { planId, document, version: number, changes, asks: asking(at, approval, document, worked), removed: approval.removed, file: { state: "writing" }, committing: false };
    const opened: Open = { from, planned: after, project: approval.project, number, folder: crypto.randomUUID(), appearance: at.settings.appearance, removed };
    open.set(planId, opened);
    dispatch({ type: "planned", plan, from, project: approval.project });
    void write(planId, opened);
    return { ok: true, value: { planId } };
  }

  /** The plan whose dialog is open, if `planId` names it. */
  function waiting(planId: number): Result<{ readonly plan: ApprovalPlan; readonly at: Open }> {
    const allowedNow = allowed("confirm");
    if (!allowedNow.ok) return allowedNow;
    const plan = allowedNow.value.parts.approval?.plan;
    const at = open.get(planId);
    return plan?.planId === planId && at !== undefined ? { ok: true, value: { plan, at } } : noPlan;
  }

  /** The runs `version.json` lists: every earlier version's, and this draft's. */
  async function runsOf(document: ProjectDocument, number: number): Promise<VersionFacts["runs"]> {
    const last = document.versions.at(-1);
    const earlier = last === undefined ? [] : ((await readFacts(source.store, source.folder, document.id, last))?.runs ?? []);
    return [...earlier, ...(document.draft?.runs ?? []).map((run) => ({ ...run, version: number }))];
  }

  /** Keeps the version's files and facts in its folder, each read back: its entry's files. */
  async function keepFiles(document: ProjectDocument, at: Open, written: WrittenFile, approved: string): Promise<VersionFile[]> {
    const folder = versionFolder(source.folder, document.id, at.folder);
    const name = keptName("redacted", document.format);
    const kept = await keep(source.store, `${folder}/${name}`, written.image ?? written.bytes);
    if (written.image !== undefined) await keep(source.store, `${folder}/${drawnName("redacted")}`, written.bytes);
    const facts: VersionFacts = {
      number: at.number,
      approved,
      reader: READER_TAG,
      build: host.build,
      appearance: at.appearance,
      pages: written.pages.map(({ width, height }) => ({ width, height })),
      marks: at.planned.marks,
      visible: at.planned.visible,
      shown: at.planned.shown,
      oneValues: at.planned.oneValues,
      removed: at.removed,
      warnings: written.warnings,
      runs: await runsOf(document, at.number),
      notRead: view()?.parts.ocr.unread.get(document.id)?.pages ?? [],
    };
    await keep(source.store, factsPath(source.folder, document.id, at.folder), versionJson(facts));
    return [{ kind: "redacted", name, ...kept }];
  }

  /** Whether the record on disk names the version: a commit whose write failed may have landed. Undefined when it can't be read. */
  async function landedAnyway(document: DocumentId, folder: string): Promise<boolean | undefined> {
    const record = await storedRecord(source.store, source.folder);
    return record && namesVersion(record, document, folder);
  }

  async function confirmed(planId: number, plan: ApprovalPlan, at: Open): Promise<Result<number>> {
    const { document } = plan;
    const removeFolder = () => source.store.remove(versionFolder(source.folder, document, at.folder)).catch(() => undefined);
    const written = at.written;
    if (written === undefined) return { ok: false, error: { code: "not-checked-yet" } };
    const approved = new Date().toISOString();
    let files: VersionFile[];
    try {
      files = await keepFiles(at.planned, at, written, approved);
    } catch {
      await removeFolder();
      return at.cancelled ? noPlan : saveFailed;
    }
    if (at.cancelled) {
      await removeFolder();
      return noPlan;
    }
    const version: Version = { number: at.number, folder: at.folder, approved, files };
    const { hidden } = at.project;
    const landed = () => host.change({ type: "approved", document, from: at.from, planned: at.planned, hidden, version });
    dispatch({ type: "approvalCommitting", planId, committing: true });
    const outcome = await host.commit((latest) => withVersion(latest, at.from, at.planned, hidden, version), landed);
    if (outcome === "failed" && (await landedAnyway(document, at.folder)) === true) landed();
    else if (outcome === "refused") {
      await removeFolder();
      open.delete(planId);
      dispatch({ type: "approvalFailed" });
      return failed;
    } else if (outcome === "failed") {
      // The record did not land, or can't be read: the folder is removed only in the first case.
      if ((await landedAnyway(document, at.folder)) === false) await removeFolder();
      dispatch({ type: "approvalCommitting", planId, committing: false });
      return saveFailed;
    }
    open.delete(planId);
    // Its findings, settled in the version, have their files deleted once it exists.
    for (const path of everyFindingsFile(recordsIn(source.folder, READER_TAG), document)) host.file(path, undefined);
    return { ok: true, value: at.number };
  }

  function cancelled(planId: number, at: Open) {
    at.cancelled = true;
    open.delete(planId);
    dispatch({ type: "approvalCancelled" });
  }

  return {
    plan(document) {
      const allowedNow = allowed("approve", document);
      if (!allowedNow.ok) return Promise.resolve(allowedNow);
      const removed = allowedNow.value.parts.documents.get(document)?.removed ?? [];
      const planId = ++plans;
      const planned = new Promise<Result<{ readonly planId: number }>>((resolve) =>
        dispatch({ type: "planning", document }, () => resolve(run(allowedNow.value, document, removed, planId))),
      );
      underWay = planned;
      return planned;
    },
    confirm(planId) {
      const found = waiting(planId);
      if (!found.ok) return Promise.resolve(found);
      const { plan, at } = found.value;
      if (plan.file.state !== "ready") return Promise.resolve({ ok: false, error: { code: "not-checked-yet" } });
      at.confirming ??= confirmed(planId, plan, at).finally(() => {
        delete at.confirming;
      });
      underWay = at.confirming;
      return at.confirming;
    },
    cancel(planId) {
      const found = waiting(planId);
      if (!found.ok) return found;
      if (found.value.plan.committing) return { ok: false, error: { code: "committing" } };
      cancelled(planId, found.value.at);
      return { ok: true, value: undefined };
    },
    settled: () => underWay,
    async closing() {
      await underWay;
      const plan = view()?.parts.approval?.plan;
      const at = plan && open.get(plan.planId);
      if (plan !== undefined && at !== undefined && !plan.committing) cancelled(plan.planId, at);
      await underWay;
    },
  };
}
