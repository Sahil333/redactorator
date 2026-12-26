import { useId, type ReactNode } from "react";
import type { MarkType } from "../engine/model/markTypes";
import type { RowSection } from "../engine/model/places";
import { PanelNotice } from "./RunNotices";
import { Chevron, groupByType, TypeGroups, type Folded, type TypeGroup } from "./TypeGroups";
import type { StageStatus } from "./useFindings";
import type { ValueRow } from "./useReview";

const sectionNames: Readonly<Record<RowSection, string>> = { pattern: "Pattern", model: "Model", manual: "Manual" };

/** What names the group of `type` in `section` among the folded ones. */
export const groupName = (section: RowSection, type: MarkType) => `${section}/${type}`;

/** The rows in a group per type, in the order of types, those a run found something new for first. */
export function newFirst(rows: readonly ValueRow[]): TypeGroup<ValueRow>[] {
  const hasNew = (group: TypeGroup<ValueRow>) => group.rows.some(({ isNew }) => isNew);
  return groupByType(rows, ({ type }) => type).sort((a, b) => Number(hasNew(b)) - Number(hasNew(a)));
}

/** How many values the section has, and where its stage is: "4 · searching page 3 of 4", "waiting", "12", "nothing found". */
function countText(count: number, stage: StageStatus | undefined): string {
  if (stage?.going !== undefined) return count === 0 ? stage.going : `${count} · ${stage.going}`;
  return count === 0 ? "nothing found" : String(count);
}

interface ReviewSectionProps {
  readonly section: RowSection;
  readonly rows: readonly ValueRow[];
  /** Its stage, if it ran on the document. */
  readonly stage: StageStatus | undefined;
  readonly folded: Folded;
  /** An open group's list of rows. */
  readonly children: (rows: readonly ValueRow[]) => ReactNode;
}

/** One of the list's three sections, Pattern, Model and Manual: its heading, which folds it, its stage's notice, and its rows under a heading per type. Nothing while it has none and its stage did not run. */
export function ReviewSection({ section, rows, stage, folded, children }: ReviewSectionProps) {
  const headingId = useId();
  if (rows.length === 0 && stage === undefined) return null;
  const name = sectionNames[section];
  const open = folded.isOpen(section);
  return (
    <div role="group" aria-labelledby={headingId} data-section={name}>
      <h3 id={headingId} data-list-heading="section" className="flex h-9 items-center justify-between gap-2 border-b border-rule bg-paper-sunk px-4 text-[13px]">
        <button type="button" aria-expanded={open} onClick={() => folded.toggle(section)} className="flex min-h-6 items-center gap-1 rounded font-bold">
          {name}
          <Chevron open={open} />
        </button>
        <span className="truncate text-xs text-ink-muted">{countText(rows.length, stage)}</span>
      </h3>
      {stage?.notice !== undefined && (
        <div className="pt-2">
          <PanelNotice line={stage.notice} />
        </div>
      )}
      {open && (
        <TypeGroups groups={newFirst(rows)} folded={folded} nameOf={(type) => groupName(section, type)} heading="h4">
          {children}
        </TypeGroups>
      )}
    </div>
  );
}
