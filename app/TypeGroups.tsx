import { useState, type ReactNode } from "react";
import { markTypeLabel, typeOrder, type MarkType } from "../engine/model/markTypes";

/** One type's rows. */
export interface TypeGroup<T> {
  readonly type: MarkType;
  readonly rows: readonly T[];
}

/**
 * `rows` in a group per type, the groups in the order of types (the built-in types in the schema's
 * order, then the user's own by name), each group's rows in the order given.
 */
export function groupByType<T>(rows: readonly T[], typeOf: (row: T) => MarkType): TypeGroup<T>[] {
  const byType = new Map<MarkType, T[]>();
  for (const row of rows) {
    const type = typeOf(row);
    const group = byType.get(type);
    if (group === undefined) byType.set(type, [row]);
    else group.push(row);
  }
  return [...byType].toSorted(([a], [b]) => typeOrder(a, b)).map(([type, grouped]) => ({ type, rows: grouped }));
}

export type Folded = ReturnType<typeof useFolded>;

const without = (folded: ReadonlySet<string>, opened: readonly string[]) => new Set([...folded].filter((each) => !opened.includes(each)));

const none: readonly string[] = [];

/**
 * The groups that are folded, by name; every group is open at first. A group opens again by itself
 * when `shown`, the names of the groups that hold the row the user went to, come to name it, and
 * when a row is retyped into it (`open`).
 */
export function useFolded(shown = none) {
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const name = shown.join("\n");
  const [was, setWas] = useState(name);
  if (was !== name) {
    setWas(name);
    if (shown.some((each) => folded.has(each))) setFolded(without(folded, shown));
  }
  return {
    isOpen: (group: string) => !folded.has(group),
    toggle: (group: string) => setFolded((current) => (current.has(group) ? without(current, [group]) : new Set([...current, group]))),
    open: (groups: readonly string[]) => setFolded((current) => without(current, groups)),
  };
}

export function Chevron({ open }: { readonly open: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className={`size-3.5 shrink-0 transition-transform ${open ? "" : "-rotate-90"}`} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="m4 6 4 4 4-4" />
    </svg>
  );
}

/** A group's button that folds or opens it: "Person · 3". */
export function GroupToggle({ group, open, onToggle }: { readonly group: TypeGroup<unknown>; readonly open: boolean; readonly onToggle: () => void }) {
  return (
    <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-6 items-center gap-1 rounded text-left hover:text-ink">
      <Chevron open={open} />
      {markTypeLabel(group.type)} · {group.rows.length}
    </button>
  );
}

type GroupHeading = "h3" | "h4";

interface TypeGroupsProps<T> {
  readonly groups: readonly TypeGroup<T>[];
  readonly folded: Folded;
  /** What names a type's group to `folded`; by default its type. */
  readonly nameOf?: (type: MarkType) => string;
  /** The heading each group's button sits in. */
  readonly heading: GroupHeading;
  /** An open group's list of rows. */
  readonly children: (rows: readonly T[]) => ReactNode;
}

/** A panel's rows under a heading per type, each group folding under its button. */
export function TypeGroups<T>({ groups, folded, nameOf = (type) => type, heading: Heading, children }: TypeGroupsProps<T>) {
  return groups.map((group) => {
    const name = nameOf(group.type);
    const open = folded.isOpen(name);
    return (
      <div key={group.type} data-type-group={group.type}>
        <Heading data-list-heading="type" className="px-3 pt-2 pb-1 text-xs font-semibold text-ink-muted">
          <GroupToggle group={group} open={open} onToggle={() => folded.toggle(name)} />
        </Heading>
        {open && children(group.rows)}
      </div>
    );
  });
}
