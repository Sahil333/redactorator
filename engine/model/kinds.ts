// What the model looks for, read from the spec in one place so that the core, the model worker and
// the settings panel cannot disagree (docs/designs/model-stage.md, Technical Plan, section 4).
import type { KindId, ModelKind, ModelSpec } from "./modelSpec";

/** The ids of the kinds that are on, in the spec's order: each by its switch, or by its default when it has none. */
export const kindsOn = (spec: ModelSpec, switched: Partial<Record<KindId, boolean>>): KindId[] =>
  spec.kinds.filter((kind) => switched[kind.id] ?? kind.onByDefault).map((kind) => kind.id);

/** The kind a label belongs to; undefined for a label that is asked and never shown. */
export const kindOf = (spec: ModelSpec, label: string): ModelKind | undefined => spec.kinds.find((kind) => kind.labels.includes(label));
