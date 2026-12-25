import type { Result } from "../../../api/errors";
import type { Session } from "../../../api/facade";
import type { ApprovalPlan } from "../../../api/state";
import type { Reading, RemovalKind } from "../../../model/document";
import { holdsApproval, proposalsOf, standingOf, type Proposal } from "../../../model/proposals";
import { joined, type DocumentId, type Project } from "../../../model/project";
import { approve, keysToFind, type Approval, type TextPlace } from "../../../model/spread";
import type { PdfClient } from "../../pdf-client/client";
import type { SessionChange } from "../changes";
import type { SessionView } from "../gate";
import { documentReadings, findPlaces, type ReadingSource } from "./readings";

/** What approving uses: the Session's state and gate, its project's readings and the PDF worker, how changes land, and where proposals are recorded. */
interface ApprovalHost {
  readonly source: ReadingSource & { readonly client: Pick<PdfClient, "match"> };
  view(): SessionView | undefined;
  allowed(command: "approve" | "confirm", document?: DocumentId): Result<SessionView>;
  dispatch(change: SessionChange, ...effects: (() => void)[]): void;
  /** Dispatches a change to the project record, which saves it. */
  change(change: SessionChange): void;
  /** Records what the approval's own search found, in every document, for the proposals. */
  searched(from: Project, to: Project, readings: ReadonlyMap<DocumentId, Reading>, places: readonly TextPlace[]): void;
}

type Planned = Awaited<ReturnType<Session["approval"]["plan"]>>;

const failed: Result<never> = { ok: false, error: { code: "approval-failed" } };
const noPlan: Result<never> = { ok: false, error: { code: "no-plan" } };
const proposalsOpen: Result<never> = { ok: false, error: { code: "proposals-open" } };

/** The approval landing: the record it makes. */
const approved = ({ document }: ApprovalPlan, project: Project): SessionChange => ({ type: "approved", project, document });

/** What the approval's own search found: the readings, where the values stand in their text, and the approval worked out from them. */
interface Worked {
  readonly readings: ReadonlyMap<DocumentId, Reading>;
  readonly places: readonly TextPlace[];
  readonly approval: Approval | undefined;
}

/** The proposals of document `id` in `project`, as `worked` found where the values stand in it. */
function proposalsAt(project: Project, id: DocumentId, { readings, places }: Pick<Worked, "readings" | "places">): Proposal[] {
  const document = joined(project).find((each) => each.id === id);
  const reading = readings.get(id);
  return document === undefined || reading === undefined ? [] : proposalsOf(project, document, standingOf(id, reading, project.hidden, places));
}

/** The other documents that will ask about a value `approval` makes `id` hide: each has a proposal of one of them. */
function asking(approval: Approval, id: DocumentId, worked: Worked): DocumentId[] {
  const { project } = approval;
  const own = new Set(project.hidden.filter(({ hiddenBy }) => hiddenBy.includes(id)).map(({ key }) => key));
  return joined(project)
    .filter((document) => document.id !== id && proposalsAt(project, document.id, worked).some(({ key }) => own.has(key)))
    .map((document) => document.id);
}

/**
 * Approving a document: searching every document again for where the hidden values stand (the
 * readings of every document, where the PDF worker finds the values), refusing it while that
 * finds a proposal it must answer, then working out what it does (`approve`), landing it at once
 * or after the heads-up, and cancelling. It changes no other document. The heads-up waits when the
 * approval hides more places here, when another document will ask about its values, or when
 * preparing the document removed kinds of content no earlier approval of it listed. The gate
 * refuses approval while a run is going on the document, a findings review is open on it, or a
 * proposal waits in it, and takes no change to the record while approval plans or waits, so an
 * approval always lands on the record it was worked out from; finding another means a command got
 * past the gate, and nothing is approved. `settled` resolves once no plan is being worked out.
 */
export function approvalOf({ source, view, allowed, dispatch, change, searched }: ApprovalHost): Session["approval"] & { settled(): Promise<unknown> } {
  let plans = 0;
  let underWay: Promise<unknown> = Promise.resolve();

  async function work(from: Project, document: DocumentId, removed: readonly RemovalKind[]): Promise<Worked> {
    const readings = await documentReadings(source, joined(from));
    const read = [...readings].map(([id, { texts }]) => ({ id, texts }));
    const places = await findPlaces(source.client, keysToFind(from, document), read);
    return { readings, places, approval: approve(from, document, readings, places, removed) };
  }

  async function run(from: Project, document: DocumentId, removed: readonly RemovalKind[], planId: number): Promise<Planned> {
    const worked = await work(from, document, removed).catch(() => undefined);
    const approval = worked?.approval;
    if (worked === undefined || approval === undefined || view()?.parts.record.present.project !== from) {
      dispatch({ type: "approvalFailed" });
      return failed;
    }
    searched(from, approval.project, worked.readings, worked.places);
    if (holdsApproval(proposalsAt(from, document, worked))) {
      dispatch({ type: "approvalCancelled" });
      return proposalsOpen;
    }
    const plan: ApprovalPlan = { planId, document, hidden: approval.hidden, asks: asking(approval, document, worked), removed: approval.removed };
    if (plan.hidden > 0 || plan.asks.length > 0 || plan.removed.length > 0) {
      dispatch({ type: "planned", plan, from, project: approval.project });
      return { ok: true, value: { landed: false, plan } };
    }
    change(approved(plan, approval.project));
    return { ok: true, value: { landed: true } };
  }

  /** The plan waiting for its heads-up, if `planId` names it. */
  function waiting(planId: number): Result<NonNullable<SessionView["parts"]["approval"]>> {
    const at = allowed("confirm");
    if (!at.ok) return at;
    const { approval } = at.value.parts;
    return approval?.plan.planId === planId ? { ok: true, value: approval } : noPlan;
  }

  return {
    plan(document) {
      const at = allowed("approve", document);
      if (!at.ok) return Promise.resolve(at);
      const from = at.value.parts.record.present.project;
      const removed = at.value.parts.documents.get(document)?.removed ?? [];
      const planId = ++plans;
      const planned = new Promise<Planned>((resolve) => dispatch({ type: "planning", document }, () => resolve(run(from, document, removed, planId))));
      underWay = planned;
      return planned;
    },
    confirm(planId) {
      const plan = waiting(planId);
      if (!plan.ok) return Promise.resolve(plan);
      if (view()?.parts.record.present.project !== plan.value.from) {
        dispatch({ type: "approvalFailed" });
        return Promise.resolve(failed);
      }
      change(approved(plan.value.plan, plan.value.project));
      return Promise.resolve({ ok: true, value: undefined });
    },
    cancel(planId) {
      const plan = waiting(planId);
      if (!plan.ok) return plan;
      dispatch({ type: "approvalCancelled" });
      return { ok: true, value: undefined };
    },
    settled: () => underWay,
  };
}
