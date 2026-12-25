import { useEffect, useId, useRef, useState } from "react";
import type { DocumentProposals } from "../engine/api/state";
import type { PageModel } from "../engine/model/document";
import type { Box, PageIndex } from "../engine/model/geometry";
import { byPlace, firstPage, type MarkTarget } from "../engine/model/marks";
import { markTypeLabel } from "../engine/model/markTypes";
import type { Proposal, ProposalAnswer } from "../engine/model/proposals";
import { plural } from "./marks";
import { pageFrameId } from "./pageGeometry";
import { StepArrow, stepArrows, stepFrom } from "./PlaceSteps";

const GATE_ID = "proposal-gate";

/** The gate's words, in one place so they are easy to change. */
const words = {
  heading: "These values are hidden in other documents",
  hideAll: "Hide all",
  hide: "Hide",
  keep: "Keep visible",
  partly: "partly hidden here",
  image: "Part of an image",
};

/** Moves focus to the gate's heading, once it is drawn: an approval refused for it, and Check in the download warning, bring it forward. */
export const focusGate = () => document.querySelector<HTMLElement>(`#${GATE_ID} h3`)?.focus();

/** The first box of a place: a text place's first line, or a part of an image's box. */
const boxOf = (target: MarkTarget): Box | undefined => (target.kind === "box" ? target.box : target.pieces[0].boxes[0]);

/** Brings a place to the middle of the pages pane, down its page as far as the place stands. */
function showPlace(page: PageModel | undefined, target: MarkTarget) {
  const frame = document.getElementById(pageFrameId(firstPage(target)));
  const pane = frame?.closest("main");
  const box = boxOf(target);
  if (frame === null || pane === null || pane === undefined || page === undefined || box === undefined) return;
  const down = (frame.offsetHeight * (box.y0 + box.y1)) / 2 / page.height;
  const top = frame.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop + down;
  pane.scrollTo({ top: top - pane.clientHeight / 2 });
}

/** A part of an image, as its picture: the part of its page as drawn, once its page is; else words. */
function ImagePart({ image, box, pageWidth }: { readonly image: ImageData | undefined; readonly box: Box; readonly pageWidth: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scale = image === undefined ? 0 : image.width / pageWidth;
  const pixels = (n: number) => Math.max(1, Math.round(n * scale));
  const [x, y, width, height] = [pixels(box.x0), pixels(box.y0), pixels(box.x1 - box.x0), pixels(box.y1 - box.y0)];
  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null || image === undefined) return;
    canvas.width = width;
    canvas.height = height;
    canvas.getContext("2d")?.putImageData(image, -x, -y, x, y, width, height);
  }, [image, x, y, width, height]);
  if (image === undefined) return <span>{words.image}</span>;
  return <canvas ref={canvasRef} role="img" aria-label={words.image} className="max-h-12 max-w-full rounded border border-rule" />;
}

interface GatePlace {
  readonly key: string;
  readonly target: MarkTarget;
}

const sameBox = (a: Box, b: Box) => a.x0 === b.x0 && a.y0 === b.y0 && a.x1 === b.x1 && a.y1 === b.y1;

/** Whether two targets are one place: a box on one page, or text starting at one offset; `byPlace` ranks boxes on a page alike. */
function samePlace(a: MarkTarget, b: MarkTarget): boolean {
  if (a.kind === "box" || b.kind === "box") return a.kind === "box" && b.kind === "box" && a.page === b.page && sameBox(a.box, b.box);
  return a.pieces[0].page === b.pieces[0].page && a.pieces[0].start === b.pieces[0].start;
}

/** Every proposed place, in page order, with the value it is of. */
function placesOf(values: readonly Proposal[]): GatePlace[] {
  return values.flatMap(({ key, places }) => places.map((target) => ({ key, target }))).toSorted(byPlace);
}

/** The gate's arrows through every proposed place, and "3 of 5", or "5 places" before the first step; said to a screen reader as each step lands. */
function GateSteps({ count, at, page, onStep }: { readonly count: number; readonly at: number | undefined; readonly page: PageIndex | undefined; readonly onStep: (at: number) => void }) {
  return (
    <div role="group" aria-label="Proposed places" className="flex min-w-0 flex-1 items-center gap-0.5 text-xs">
      {[stepArrows.previous, stepArrows.next].map((arrow) => (
        <button
          key={arrow.label}
          type="button"
          aria-label={`${arrow.label} proposed place`}
          title={`${arrow.label} place`}
          onClick={() => onStep(stepFrom(at, arrow.by, count))}
          className="inline-flex size-6 shrink-0 items-center justify-center rounded hover:bg-paper-sunk"
        >
          <StepArrow path={arrow.path} />
        </button>
      ))}
      <span aria-hidden="true">{at === undefined ? plural(count, "place") : `${at + 1} of ${count}`}</span>
      <span aria-live="polite" className="sr-only">
        {at === undefined || page === undefined ? "" : `${at + 1} of ${count}, page ${page + 1}`}
      </span>
    </div>
  );
}

interface ProposalGateProps {
  readonly proposals: DocumentProposals | undefined;
  /** Whether answers are taken now. */
  readonly canAnswer: boolean;
  readonly onAnswer: (keys: readonly string[], answer: ProposalAnswer) => void;
  /** The open document's pages as drawn, and their sizes, for a part of an image and to show a place. */
  readonly pageImages: ReadonlyMap<PageIndex, ImageData>;
  /** By page index. */
  readonly pages: readonly PageModel[];
}

interface ProposalRowProps extends Pick<ProposalGateProps, "canAnswer" | "onAnswer" | "pageImages" | "pages"> {
  readonly proposal: Proposal;
  readonly selected: boolean;
  readonly onSelect: () => void;
}

function ProposalRow({ proposal, selected, onSelect, canAnswer, onAnswer, pageImages, pages }: ProposalRowProps) {
  const [first] = proposal.places;
  const page = first === undefined ? undefined : firstPage(first);
  const name = proposal.image === undefined ? proposal.text : words.image;
  const kind = [markTypeLabel(proposal.typeHere ?? proposal.type), plural(proposal.places.length, "place"), ...(proposal.hideOnly ? [words.partly] : [])].join(" · ");
  return (
    <li aria-current={selected ? "true" : undefined} className="flex items-start gap-2 border-t border-accent/30 px-3 py-2 aria-[current=true]:bg-paper-raised">
      <div className="min-w-0 flex-1">
        <button type="button" onClick={onSelect} className="block min-h-6 max-w-full truncate text-left leading-6 hover:underline">
          {first?.kind === "box" && page !== undefined ? <ImagePart image={pageImages.get(page)} box={first.box} pageWidth={pages[page]?.width ?? 1} /> : name}
        </button>
        <span className="block text-xs text-ink-muted">{kind}</span>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <button
          type="button"
          aria-label={`${words.hide} ${name}`}
          disabled={!canAnswer}
          onClick={() => onAnswer([proposal.key], "hide")}
          className="rounded border border-ink px-2 py-0.5 text-xs enabled:hover:bg-paper-sunk disabled:opacity-40"
        >
          {words.hide}
        </button>
        {!proposal.hideOnly && (
          <button
            type="button"
            aria-label={`Keep ${name} visible`}
            disabled={!canAnswer}
            onClick={() => onAnswer([proposal.key], "keep")}
            className="rounded px-2 py-0.5 text-xs text-ink-muted underline enabled:hover:text-ink disabled:opacity-40"
          >
            {words.keep}
          </button>
        )}
      </div>
    </li>
  );
}

/**
 * The gate at the top of the Marks panel (docs/designs/phased-workbench.md, section 9): each value
 * hidden in another document that stands readable here and is not answered, with Hide and Keep
 * visible, Hide all, and arrows through every proposed place in page order, each step selecting
 * its row and bringing the place into view. A value already marked here offers Hide alone, in the
 * type it is marked with here. Nothing while there are none.
 */
export function ProposalGate({ proposals, pages, ...row }: ProposalGateProps) {
  const headingId = useId();
  // The place shown, not its index: an answer to another row changes the list under it.
  const [shown, setShown] = useState<GatePlace | undefined>(undefined);
  const values = proposals?.values ?? [];
  const places = placesOf(values);
  const found = shown === undefined ? -1 : places.findIndex((place) => place.key === shown.key && samePlace(place.target, shown.target));
  const at = found === -1 ? undefined : found;
  if (values.length === 0) return undefined;
  const step = (to: number) => {
    const place = places[to];
    if (place === undefined) return;
    setShown(place);
    showPlace(pages[firstPage(place.target)], place.target);
  };
  return (
    <section id={GATE_ID} aria-labelledby={headingId} className="mx-4 mb-2 rounded-md border border-accent/40 bg-accent-wash">
      <h3 id={headingId} tabIndex={-1} className="px-3 pt-2 font-semibold">
        {words.heading}
      </h3>
      <div className="flex items-center gap-2 px-3 py-1.5">
        <GateSteps count={places.length} at={at} page={at === undefined ? undefined : shown && firstPage(shown.target)} onStep={step} />
        <button
          type="button"
          aria-label={`${words.hideAll}, ${plural(values.length, "value")}`}
          disabled={!row.canAnswer}
          onClick={() => row.onAnswer(values.map(({ key }) => key), "hide")}
          className="shrink-0 rounded border border-ink px-2 py-0.5 text-xs enabled:hover:bg-paper-sunk disabled:opacity-40"
        >
          {words.hideAll}
        </button>
      </div>
      <ul>
        {values.map((proposal) => (
          <ProposalRow
            key={proposal.key}
            proposal={proposal}
            selected={at !== undefined && shown?.key === proposal.key}
            onSelect={() => step(places.findIndex(({ key }) => key === proposal.key))}
            pages={pages}
            {...row}
          />
        ))}
      </ul>
    </section>
  );
}
