import { useEffect, useId, useRef } from "react";
import type { PageModel } from "../engine/model/document";
import type { Box, PageIndex } from "../engine/model/geometry";
import { firstPage, type MarkTarget } from "../engine/model/marks";
import { markTypeLabel } from "../engine/model/markTypes";
import type { Proposal, ProposalAnswer } from "../engine/model/proposals";
import { namesText } from "../engine/model/merges";
import { plural } from "./marks";
import { pageFrameId } from "./pageGeometry";
import { PlaceArrows } from "./PlaceTicks";
import { samePlace, type ProposedStep } from "./ProposedPlaces";
import { groupByType, TypeGroups, useFolded } from "./TypeGroups";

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

/** With the place stepped to, which the page draws stronger, while one is. */
interface ProposalGateProps extends ProposedStep {
  /** The values it asks about, one at least. */
  readonly values: readonly Proposal[];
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
  /** The place of it stepped to, while one is. */
  readonly at: number | undefined;
  readonly onStep: (at: number) => void;
}

const buttonStyle = "rounded border px-2 py-0.5 text-xs disabled:opacity-40";

/** The type a value is shown with here: the one the document marks it with, when it does. */
const typeOf = (proposal: Proposal) => proposal.typeHere ?? proposal.type;

/** A value's row: its name, or each name of values another document merged, which goes to its first place, its type and places with the arrows through them, and Hide beside Keep visible. */
function ProposalRow({ proposal, at, onStep, canAnswer, onAnswer, pageImages, pages }: ProposalRowProps) {
  const [first] = proposal.places;
  const page = first === undefined ? undefined : firstPage(first);
  const names = proposal.values.map(({ text }) => text);
  const name = proposal.image === undefined ? namesText(names) : words.image;
  const shownPlace = at === undefined ? undefined : proposal.places[at];
  const type = markTypeLabel(typeOf(proposal));
  return (
    <li aria-current={at === undefined ? undefined : "true"} className="group px-4 py-2 aria-[current=true]:bg-mark-wash">
      <button type="button" onClick={() => onStep(0)} className="block min-h-6 max-w-full text-left leading-6 hover:underline">
        {first?.kind === "box" && page !== undefined ? <ImagePart image={pageImages.get(page)} box={first.box} pageWidth={pages[page]?.width ?? 1} /> : names.map((each) => <span key={each} className="block truncate">{each}</span>)}
      </button>
      <div className="flex items-center text-xs text-ink-muted">
        <span className="min-h-6 min-w-0 truncate leading-6">
          <span className="sr-only">{type} · </span>
          {plural(proposal.places.length, "place")}
          {proposal.hideOnly && ` · ${words.partly}`}
        </span>
        <PlaceArrows name={name} count={proposal.places.length} at={at} page={shownPlace && firstPage(shownPlace)} onStep={onStep} />
      </div>
      <div className="mt-1 flex items-center gap-1.5">
        <button
          type="button"
          aria-label={`${words.hide} ${name}`}
          disabled={!canAnswer}
          onClick={() => onAnswer([proposal.key], "hide")}
          className={`${buttonStyle} border-primary bg-primary text-white enabled:hover:bg-primary/85`}
        >
          {words.hide}
        </button>
        <button
          type="button"
          aria-label={`Keep ${name} visible`}
          disabled={!canAnswer}
          onClick={() => onAnswer([proposal.key], "keep")}
          className={`${buttonStyle} border-field enabled:hover:bg-paper-sunk`}
        >
          {words.keep}
        </button>
      </div>
    </li>
  );
}

/**
 * The gate at the top of the list (docs/designs/phased-workbench.md, section 9): each value
 * hidden in another document that stands readable here and is not answered, with Hide and Keep
 * visible, and Hide all, under a heading per type, as the marks are. An accent bar down its left
 * edge sets it apart from the rows. Each row's arrows step through its places, bringing each into view, where
 * the page draws it stronger. A value already marked here offers Hide alone, in the type it is
 * marked with here.
 */
export function ProposalGate({ values, shown, onShow, pages, ...row }: ProposalGateProps) {
  const headingId = useId();
  // A folded group's rows can't be stepped to, so no step reopens one.
  const folded = useFolded();
  const step = (proposal: Proposal, to: number) => {
    const target = proposal.places[to];
    if (target === undefined) return;
    onShow({ key: proposal.key, target });
    showPlace(pages[firstPage(target)], target);
  };
  return (
    <section id={GATE_ID} aria-labelledby={headingId} className="mb-2 border-l-[3px] border-accent py-1">
      <div className="flex items-start justify-between gap-2 px-4">
        <h3 id={headingId} tabIndex={-1} className="font-semibold">
          {words.heading}
        </h3>
        <button
          type="button"
          aria-label={`${words.hideAll}, ${plural(values.length, "value")}`}
          disabled={!row.canAnswer}
          onClick={() => row.onAnswer(values.map(({ key }) => key), "hide")}
          className={`${buttonStyle} shrink-0 border-field enabled:hover:bg-paper-sunk`}
        >
          {words.hideAll}
        </button>
      </div>
      <TypeGroups groups={groupByType(values, typeOf)} folded={folded} heading="h4">
        {(grouped) => (
          <ul>
            {grouped.map((proposal) => {
              const at = shown === undefined ? -1 : proposal.places.findIndex((target) => samePlace({ key: proposal.key, target }, shown));
              return <ProposalRow key={proposal.key} proposal={proposal} at={at === -1 ? undefined : at} onStep={(to) => step(proposal, to)} pages={pages} {...row} />;
            })}
          </ul>
        )}
      </TypeGroups>
    </section>
  );
}
