import { useEffect, useRef, useState, type RefObject } from "react";
import type { MarkTypeOption } from "../engine/model/markTypes";
import { CloseFindingsDialog } from "./CloseFindingsDialog";
import { ConfirmFindingsDialog } from "./ConfirmFindingsDialog";
import { FindingRow } from "./FindingRow";
import { plural } from "./marks";
import { NotSearched } from "./RunNotices";
import { StageDots, stageNames } from "./StageDots";
import type { OpenReview, StagePanel } from "./useFindings";

interface FindingsPanelProps {
  readonly id: string;
  readonly width: number;
  readonly panel: StagePanel;
  /** Every type a mark can have, for a finding's type picker. */
  readonly typeOptions: readonly MarkTypeOption[];
  /** Why no finding can be changed now, such as while the cleaned pages show: said under the heading, with every control of the review disabled. */
  readonly locked?: string;
}

/** One checkbox for every finding: ticked when all are, empty when none is, a dash when some are. A click ticks all, or unticks all when all are ticked. */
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
      checked={ticked === all}
      onChange={() => onTicked(ticked !== all)}
      className="size-4 shrink-0 accent-accent"
    />
  );
}

/**
 * A document's findings panel, in the marks panel's place. With the model stage it has a dot per
 * stage under the list, which brings that stage to the front; it never changes the stage in front
 * by itself. The stage in front shows its open findings review, or what it is doing.
 */
export function FindingsPanel({ id, width, panel, typeOptions, locked }: FindingsPanelProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    // The run's Stop button is gone: focus that had nowhere to go comes here, and no other is taken.
    if (document.activeElement === document.body) headingRef.current?.focus();
  }, []);

  const staged = panel.dots.length > 0;
  const { review } = panel;
  // The dots keep their place in the tree as the stage in front changes, so the one pressed keeps focus.
  return (
    <aside id={id} aria-label="Findings" className="flex min-h-0 shrink-0 flex-col bg-paper-raised" style={{ width }}>
      {review === undefined ? (
        <>
          <h2 ref={headingRef} tabIndex={-1} className="px-4 pt-4 pb-2 font-display font-semibold text-lg">
            {stageNames[panel.front.stage]}
          </h2>
          <p className="min-h-0 flex-1 border-t border-rule px-4 py-3 text-ink-muted">{panel.front.name}</p>
        </>
      ) : (
        <ReviewList key={`list-${review.stage}`} review={review} heading={staged ? stageNames[review.stage] : "Findings"} headingRef={headingRef} typeOptions={typeOptions} locked={locked} />
      )}
      {staged && <StageDots dots={panel.dots} front={panel.front.stage} onFront={panel.onFront} />}
      {review !== undefined && <ReviewActions key={`actions-${review.stage}`} review={review} locked={locked} />}
    </aside>
  );
}

interface ReviewListProps {
  readonly review: OpenReview;
  readonly heading: string;
  readonly headingRef: RefObject<HTMLHeadingElement | null>;
  readonly typeOptions: readonly MarkTypeOption[];
  readonly locked: string | undefined;
}

/** A stage's open findings review: every finding, in the order the review opened in, to tick or untick, retype, or select to move its edges on the pages. */
function ReviewList({ review, heading, headingRef, typeOptions, locked }: ReviewListProps) {
  const { findings } = review;
  const ticked = findings.filter((finding) => finding.ticked).length;
  return (
    <fieldset disabled={locked !== undefined} className="contents">
      <div className="flex items-center gap-2 px-4 pt-4 pb-2">
        <SelectAll ticked={ticked} all={findings.length} onTicked={review.setAllTicked} />
        <h2 ref={headingRef} tabIndex={-1} className="flex-1 font-display font-semibold text-lg">
          {heading}
        </h2>
        <span className="text-xs text-ink-muted">{plural(findings.length, "finding")}</span>
      </div>
      {locked !== undefined && <p className="px-4 pb-2 text-xs text-ink-muted">{locked}</p>}
      <NotSearched stage={review.stage} run={review} />
      <ul className="min-h-0 flex-1 overflow-y-auto border-t border-rule">
        {findings.map((finding) => (
          <FindingRow
            key={finding.key}
            finding={finding}
            typeOptions={typeOptions}
            selected={review.selected?.key === finding.key}
            onTicked={(on) => review.setTicked(finding.key, on)}
            onSelect={() => review.select(finding.key)}
            onChoose={(type) => review.choose(finding.key, type)}
          />
        ))}
      </ul>
    </fieldset>
  );
}

/** A stage's review's Accept and Close, each after a dialog. */
function ReviewActions({ review, locked }: { readonly review: OpenReview; readonly locked: string | undefined }) {
  const [asking, setAsking] = useState<"confirm" | "close" | undefined>(undefined);
  const { findings } = review;
  return (
    <>
      <fieldset disabled={locked !== undefined} className="contents">
        <div className="flex shrink-0 justify-end gap-2 border-t border-rule px-4 py-3">
          <button
            type="button"
            disabled={!review.canClose}
            onClick={() => setAsking("close")}
            className="shrink-0 rounded-md border border-rule px-3 py-1.5 whitespace-nowrap enabled:hover:bg-paper-sunk disabled:opacity-40"
          >
            Close
          </button>
          <button
            type="button"
            disabled={!review.canConfirm}
            onClick={() => setAsking("confirm")}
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
            review.confirm();
          }}
          onCancel={() => setAsking(undefined)}
        />
      )}
      {asking === "close" && (
        <CloseFindingsDialog
          findings={findings.length}
          onClose={() => {
            setAsking(undefined);
            review.close();
          }}
          onCancel={() => setAsking(undefined)}
        />
      )}
    </>
  );
}
