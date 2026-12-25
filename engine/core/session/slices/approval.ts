import type { ApprovalPlan } from "../../../api/state";
import type { Project } from "../../../model/project";
import type { SessionChange } from "../changes";

/** The approval whose dialog is open. */
export interface ApprovalPart {
  readonly plan: ApprovalPlan;
  /** The project record it was worked out from: it lands only on that record. */
  readonly from: Project;
  /** The project record it makes. */
  readonly project: Project;
}

/** The plan whose dialog is open, with its file's state; landing, failing or cancelling ends it. */
export function approval(part: ApprovalPart | undefined, change: SessionChange): ApprovalPart | undefined {
  switch (change.type) {
    case "planned":
      return { plan: change.plan, from: change.from, project: change.project };
    case "approvalFile":
      return part?.plan.planId === change.planId ? { ...part, plan: { ...part.plan, file: change.file } } : part;
    case "approvalCommitting":
      return part?.plan.planId === change.planId ? { ...part, plan: { ...part.plan, committing: change.committing } } : part;
    case "approved":
    case "approvalFailed":
    case "approvalCancelled":
      return undefined;
    default:
      return part;
  }
}
