// The model's state at the engine root, beside the PDF worker's status, so it outlives a project
// (docs/designs/model-stage.md, Technical Plan, section 11).
import type { ModelState } from "../../api/state";
import type { DownloadErrorCode } from "../../model/errors";
import { modelKinds } from "../../model/kinds";
import { modelSpec } from "../../model/modelSpec";
import type { Settings } from "../../model/project";
import type { LibraryChange } from "../library/changes";

export interface ModelPart {
  readonly state: ModelState;
  /** Whether the stored settings have been read, so whether they ask for the model is known; settings that could not be read never count. */
  readonly settingsRead: boolean;
}

/** What the download worker answered, or that a download starts. */
export type ModelChange =
  | { readonly type: "modelStatus"; readonly stored: boolean; readonly agreed: boolean }
  | { readonly type: "modelProgress"; readonly done: number; readonly of: number }
  | { readonly type: "modelReady" }
  /** `removed`: the stored pieces a check found missing or wrong, and deleted. */
  | { readonly type: "modelChecked"; readonly removed: number }
  | { readonly type: "modelRemoved" }
  | { readonly type: "modelFailed"; readonly code: DownloadErrorCode; readonly status?: number; readonly kept?: { readonly done: number; readonly of: number } };

export const firstModel: ModelPart = { state: { is: "checking" }, settingsRead: false };

const ready: ModelState = { is: "ready" };

function next(state: ModelState, change: ModelChange): ModelState {
  switch (change.type) {
    case "modelStatus":
      return change.stored ? ready : { is: "absent", agreed: change.agreed };
    case "modelProgress":
      return { is: "downloading", done: change.done, of: change.of };
    case "modelReady":
      return ready;
    // Only a stored model is checked, and only an agreed one is stored.
    case "modelChecked":
      return change.removed > 0 ? { is: "absent", agreed: true } : state;
    case "modelRemoved":
      return { is: "absent", agreed: false };
    case "modelFailed": {
      const { type: _, ...failure } = change;
      return { is: "failed", ...failure };
    }
  }
}

/** The model's part after `change`: a change of its own, wrapped as the root dispatches it, or one of the Library's. */
export function model(part: ModelPart, change: { readonly type: "model"; readonly change: ModelChange } | LibraryChange): ModelPart {
  if (change.type === "model") return { ...part, state: next(part.state, change.change) };
  // Unreadable settings leave the defaults in use, which may not be what the user chose.
  return change.type === "storeLoaded" && typeof change.settings !== "string" && !part.settingsRead ? { ...part, settingsRead: true } : part;
}

/**
 * Whether the download starts by itself, with no question: the model is absent, the user agreed
 * before, and the stored settings, once read, ask for the model with at least one kind on (D55;
 * with no kind on, a run needs no model: owner, 10 December 2026).
 */
export const startsByItself = ({ state, settingsRead }: ModelPart, settings: Settings): boolean =>
  settingsRead && state.is === "absent" && state.agreed && modelKinds(modelSpec, settings) !== undefined;
