import schema from "../../dataset/ground-truth.schema.json" with { type: "json" };

/** A type id from the ground-truth schema, or `custom:<name>` for a type the user typed. */
export type MarkType = string;

/** The type of a mark that is removed in both modes, and has no stand-in. */
export const REDACTED: MarkType = "other";

export interface MarkTypeOption {
  readonly id: MarkType;
  readonly label: string;
}

// The general types are DET-1's entity types and the three a drawn box needs.
const { generalType, identifierType } = schema.$defs;

/** The schema's types: the general ones, then the identifiers Auto mode finds that are not one of them. */
export const builtInMarkTypes: readonly MarkTypeOption[] = [...generalType.oneOf, ...identifierType.oneOf].map((type) => ({ id: type.const, label: type.title }));

/** The ids of the general types, which the type picker lists first and outside any pack. */
export const generalTypeIds: ReadonlySet<MarkType> = new Set(generalType.oneOf.map((type) => type.const));

const customPrefix = "custom:";

export const customMarkType = (name: string): MarkTypeOption => ({ id: `${customPrefix}${name}`, label: name });

/** The name of a type the user typed, or undefined for a built-in type. */
export const customTypeName = (type: MarkType): string | undefined => (type.startsWith(customPrefix) ? type.slice(customPrefix.length) : undefined);

export function markTypeLabel(type: MarkType): string {
  return customTypeName(type) ?? builtInMarkTypes.find((option) => option.id === type)?.label ?? type;
}

/** A type of the built-in list, or one the user named. */
export const isMarkType = (type: string): boolean => builtInMarkTypes.some(({ id }) => id === type) || (customTypeName(type)?.trim() ?? "") !== "";

/** Negative when `a` comes before `b`, compared code point by code point; a name before the longer names it starts. */
function byCodePoint(a: string, b: string): number {
  const [left, right] = [[...a], [...b]];
  const at = left.findIndex((point, index) => point !== right[index]);
  if (at === -1) return left.length - right.length;
  return (left[at]?.codePointAt(0) ?? 0) - (right[at]?.codePointAt(0) ?? -1);
}

/** A built-in type's place in the schema's order; every other type comes after them all. */
const rank = (type: MarkType) => {
  const at = builtInMarkTypes.findIndex(({ id }) => id === type);
  return at === -1 ? builtInMarkTypes.length : at;
};

/**
 * The order of types that breaks a tie between them (docs/designs/pseudonyms-and-restore.md, D4):
 * the built-in types in the schema's order, then custom types by name, compared code point by
 * code point. Negative when `a` comes first.
 */
export const typeOrder = (a: MarkType, b: MarkType): number => rank(a) - rank(b) || byCodePoint(customTypeName(a) ?? a, customTypeName(b) ?? b);
