import { useEffect, useId, useRef, useState } from "react";
import type { MarkTypeOption } from "../engine/model/markTypes";
import { CloseFindingsDialog } from "./CloseFindingsDialog";
import { ConfirmFindingsDialog } from "./ConfirmFindingsDialog";
import { FindingRow } from "./FindingRow";
import { headingFocus } from "./PanelTabs";
import { PanelNotice } from "./RunNotices";
import { groupByType, TypeGroups, useFolded, type GroupHeading } from "./TypeGroups";
import type { OpenReview, PanelSection, ReviewPanel } from "./useFindings";

interface FindingsPanelProps {
  readonly id: string;
  /** Whether the Marks tab is in front of it. */
  readonly behind: boolean;
  readonly panel: ReviewPanel;
  /** Every type a mark can have, for a finding's type picker. */
  readonly typeOptions: readonly MarkTypeOption[];
  /** Accept was pressed, and agreed to in its dialog: the ticked findings are about to be marks. */
  readonly onAccept: () => void;
  /** Why no finding can be changed now, such as while the cleaned pages show: said under the heading, with every control of the review disabled. */
  readonly locked?: string;
}

/** One checkbox for every row of the panel: ticked when all are, empty when none is, a dash when some are. A click ticks all, or unticks all when all are ticked. */
function SelectAll({ ticked, all, onTicked }: { readonly ticked: number; readonly all: number; readonly onTicked: (ticked: boolean) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const some = ticked > 0 && ticked < all;
  useEffect(() => {
    if (ref.current !== null) ref.current.indeterminate = some;
  }, [some]);
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label="All findings"
      checked={all > 0 && ticked === all}
      disabled={all === 0}
      onChange={() => onTicked(ticked !== all)}
      className="size-4 shrink-0 accent-accent"
    />
  );
}

/**
 * The bar over the rows while findings are picked to merge (docs/designs/merge-findings.md): how
 * many are picked, Merge, which says why when it can't merge them, and Clear.
 */
function MergeBar({ review, onCleared }: { readonly review: OpenReview; readonly onCleared: () => void }) {
  const { picks, mergeRefusal } = review;
  if (picks.length === 0) return null;
  return (
    <div className="flex items-center gap-2 border-b border-rule bg-accent-wash px-4 py-2">
      <span className="flex-1 text-sm font-semibold text-accent">{picks.length} picked</span>
      <button
        type="button"
        disabled={mergeRefusal !== undefined}
        title={mergeRefusal}
        aria-description={mergeRefusal}
        onClick={review.merge}
        className="min-h-6 shrink-0 rounded-md bg-accent px-3 py-1 text-sm font-semibold whitespace-nowrap text-paper-raised enabled:hover:bg-accent/85 disabled:opacity-40"
      >
        Merge
      </button>
      <button
        type="button"
        onClick={() => {
          review.clearPicks();
          onCleared();
        }}
        className="min-h-6 shrink-0 rounded-md border border-rule bg-paper-raised px-3 py-1 text-sm whitespace-nowrap hover:bg-paper-sunk"
      >
        Clear
      </button>
    </div>
  );
}

/**
 * A document's findings panel, under the Findings tab: the rows of every stage's findings
 * review in one list, a section per stage under a header that says where the stage is, and one
 * Close and one Accept for them all (docs/designs/model-stage.md, appendix C). A run of the
 * pattern stage alone has one section and no header, as in phase 4. The tab names it, so its
 * heading is for screen readers.
 */
export function FindingsPanel({ id, behind, panel, typeOptions, onAccept, locked }: FindingsPanelProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    // The run's Stop button is gone, or the marks panel is now behind this one: focus that had nowhere to go comes here, and no other is taken.
    const focused = document.activeElement;
    if (focused === document.body || focused?.closest("[hidden]")) headingRef.current?.focus();
  }, []);

  const { review } = panel;
  const ticked = review.findings.filter((finding) => finding.ticked).length;
  const [only] = panel.sections;
  return (
    <aside id={id} aria-label="Findings" data-tour="findings" hidden={behind} className="flex min-h-0 flex-1 flex-col">
      <fieldset disabled={locked !== undefined} className="contents">
        <div className={`flex items-center gap-2 px-4 pt-3 pb-2 ${headingFocus}`}>
          <SelectAll ticked={ticked} all={review.findings.length} onTicked={review.setAllTicked} />
          <h2 ref={headingRef} tabIndex={-1} className="sr-only">
            Findings
          </h2>
          <span className="text-xs text-ink-muted">{panel.count}</span>
        </div>
        {locked !== undefined && <p className="px-4 pb-2 text-xs text-ink-muted">{locked}</p>}
        {!panel.headed && only?.notice !== undefined && <PanelNotice line={only.notice} />}
        <p className="sr-only" aria-live="polite">
          {review.pickSaid}
        </p>
        <div
          onKeyDown={(event) => {
            // The type picker takes its own Escape; Accept's and Close's dialogs sit outside the list.
            if (event.key === "Escape" && !event.defaultPrevented && review.picks.length > 0) review.clearPicks();
          }}
          className="min-h-0 flex-1 overflow-y-auto border-t border-rule"
        >
          {panel.empty !== undefined && <p className="px-4 pt-3 text-ink-muted">{panel.empty}</p>}
          <MergeBar review={review} onCleared={() => headingRef.current?.focus()} />
          {panel.headed ? (
            panel.sections.map((section) => <Section key={section.stage} section={section} review={review} typeOptions={typeOptions} />)
          ) : (
            <Rows findings={only?.findings ?? []} review={review} typeOptions={typeOptions} heading="h3" />
          )}
        </div>
      </fieldset>
      <ReviewActions review={review} onAccept={onAccept} locked={locked} />
    </aside>
  );
}

interface RowsProps {
  readonly findings: PanelSection["findings"];
  readonly review: OpenReview;
  readonly typeOptions: readonly MarkTypeOption[];
  /** The heading each type's group sits under. */
  readonly heading: GroupHeading;
}

/**
 * A section's findings under a heading per type, each group's rows in the order its review gives
 * them, to tick or untick, retype, or select to move their edges on the pages. A retyped row moves
 * to its new type's group, and focus goes with it to its type control.
 */
function Rows({ findings, review, typeOptions, heading }: RowsProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const retyped = useRef<string>(undefined);
  const [pointerPick, setPointerPick] = useState<string>();
  const folded = useFolded(findings.find(({ key }) => key === review.selected?.key)?.type);
  const picked = new Set(review.picks.map(({ key }) => key));
  useEffect(() => {
    const key = retyped.current;
    if (key === undefined) return;
    retyped.current = undefined;
    const rows = [...(listRef.current?.querySelectorAll<HTMLElement>("[data-key]") ?? [])];
    rows.find((row) => row.dataset.key === key)?.querySelector<HTMLElement>("[data-retype]")?.focus();
  }, [findings]);
  return (
    <div ref={listRef}>
      <TypeGroups groups={groupByType(findings, ({ type }) => type)} folded={folded} heading={heading}>
        {(rows) => (
          <ul>
            {rows.map((finding) => (
              <FindingRow
                key={finding.key}
                finding={finding}
                typeOptions={typeOptions}
                selectedPlace={review.selected?.key === finding.key ? review.selectedPlace : undefined}
                pickedByPointer={pointerPick === finding.key}
                picked={picked.has(finding.key)}
                onPick={() => review.pick(finding.key)}
                onTicked={(on) => review.setTicked(finding.key, on)}
                onSelect={() => review.select(finding.key)}
                onShow={(place) => review.show(finding.key, place)}
                onChoose={(type, byPointer) => {
                  // A type it already has moves nothing, and leaves no focus to move later.
                  if (type !== finding.type) {
                    folded.open(type);
                    retyped.current = finding.key;
                  }
                  setPointerPick(byPointer ? finding.key : undefined);
                  review.choose(finding.key, type);
                }}
              />
            ))}
          </ul>
        )}
      </TypeGroups>
    </div>
  );
}

/** A stage's section: its header, its notice, and its rows. */
function Section({ section, review, typeOptions }: { readonly section: PanelSection } & Omit<RowsProps, "findings" | "heading">) {
  const headerId = useId();
  return (
    <div role="group" aria-labelledby={headerId}>
      <h3 id={headerId} className="px-4 pt-3 pb-2 text-xs font-semibold text-ink-muted">
        {section.header}
      </h3>
      {section.notice !== undefined && <PanelNotice line={section.notice} />}
      <Rows findings={section.findings} review={review} typeOptions={typeOptions} heading="h4" />
    </div>
  );
}

/** The panel's Close and Accept, each after a dialog unless there is no row, for every section's rows; while the run is going both wait, and say why. */
function ReviewActions({ review, onAccept, locked }: Pick<FindingsPanelProps, "onAccept"> & { readonly review: OpenReview; readonly locked: string | undefined }) {
  const [asking, setAsking] = useState<"confirm" | "close" | undefined>(undefined);
  const { findings, waiting } = review;
  const act = {
    confirm: () => {
      onAccept();
      review.confirm();
    },
    close: review.close,
  };
  const press = (action: "confirm" | "close") => (findings.length === 0 ? act[action]() : setAsking(action));
  const why = { title: waiting, "aria-description": waiting };
  return (
    <>
      <fieldset disabled={locked !== undefined} className="contents">
        <div className="flex shrink-0 justify-end gap-2 border-t border-rule px-4 py-3">
          <button
            type="button"
            disabled={!review.canClose}
            onClick={() => press("close")}
            {...why}
            className="shrink-0 rounded-md border border-rule px-3 py-1.5 whitespace-nowrap enabled:hover:bg-paper-sunk disabled:opacity-40"
          >
            Close
          </button>
          <button
            type="button"
            disabled={!review.canConfirm}
            onClick={() => press("confirm")}
            {...why}
            data-tour="accept"
            className="shrink-0 rounded-md bg-ink px-3.5 py-1.5 whitespace-nowrap text-paper enabled:hover:bg-ink/85 disabled:opacity-40"
          >
            Accept
          </button>
        </div>
      </fieldset>
      {asking === "confirm" && (
        <ConfirmFindingsDialog
          ticked={findings.filter((finding) => finding.ticked).length}
          all={findings.length}
          onConfirm={() => {
            setAsking(undefined);
            act.confirm();
          }}
          onCancel={() => setAsking(undefined)}
        />
      )}
      {asking === "close" && (
        <CloseFindingsDialog
          findings={findings.length}
          onClose={() => {
            setAsking(undefined);
            act.close();
          }}
          onCancel={() => setAsking(undefined)}
        />
      )}
    </>
  );
}
