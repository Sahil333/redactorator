// What the model looks for, read from the spec in one place so that the core, the model worker and
// the settings panel cannot disagree (docs/designs/model-stage.md, Technical Plan, section 4).
import type { KindId, ModelKind, ModelSpec } from "./modelSpec";
import type { Settings } from "./project";

/** Whether `kind` is on: by its switch, or by its default when it has none. */
export const isOn = (kind: ModelKind, switched: Partial<Record<KindId, boolean>>): boolean => switched[kind.id] ?? kind.onByDefault;

/** The ids of the kinds that are on, in the spec's order. */
export const kindsOn = (spec: ModelSpec, switched: Partial<Record<KindId, boolean>>): KindId[] =>
  spec.kinds.filter((kind) => isOn(kind, switched)).map((kind) => kind.id);

/**
 * The kinds a run's model stage looks for, from the settings as Auto is pressed; undefined when the
 * run has no model stage: "patterns only" is chosen, or no kind is on, which runs the patterns alone
 * and needs no model (owner, 10 December 2026).
 */
export function modelKinds(spec: ModelSpec, settings: Pick<Settings, "auto" | "kinds">): KindId[] | undefined {
  if (settings.auto !== "patterns-and-model") return undefined;
  const on = kindsOn(spec, settings.kinds);
  return on.length === 0 ? undefined : on;
}

/** The kind a label belongs to; undefined for a label that is asked and never shown. */
export const kindOf = (spec: ModelSpec, label: string): ModelKind | undefined => spec.kinds.find((kind) => kind.labels.includes(label));
