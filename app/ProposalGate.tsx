import { useEffect, useId, useRef } from "react";
import type { DocumentProposals } from "../engine/api/state";
import type { PageModel } from "../engine/model/document";
import type { Box, PageIndex } from "../engine/model/geometry";
import { firstPage } from "../engine/model/marks";
import { markTypeLabel } from "../engine/model/markTypes";
import type { DocumentId } from "../engine/model/project";
import type { Proposal, ProposalAnswer } from "../engine/model/proposals";
import { listed } from "./errors";
import { plural } from "./marks";
import { pageFrameId } from "./pageGeometry";

const GATE_ID = "proposal-gate";

/** Moves focus to the gate's heading, once it is drawn: an approval refused for it, and Review in the download warning, bring it forward. */
export const focusGate = () => document.querySelector<HTMLElement>(`#${GATE_ID} h3`)?.focus();

/** Brings a proposal's first place into view: its page, in the middle of the pages pane. */
const showPlace = (page: PageIndex) => document.getElementById(pageFrameId(page))?.scrollIntoView({ block: "center", inline: "nearest" });

/** Where a proposal's value is hidden, in words: the documents' names, and "a removed document". */
function sourcesOf({ hiddenIn, removed }: Pick<Proposal, "hiddenIn" | "removed">, files: ReadonlyMap<DocumentId, string>): string[] {
  return [...hiddenIn.map((id) => files.get(id) ?? ""), ...(removed ? ["a removed document"] : [])];
}

/** The gate's heading: "Hidden in Lease.pdf", or for values from more than two documents, "Hidden in 3 other documents". */
function headingText(values: readonly Proposal[], files: ReadonlyMap<DocumentId, string>): string {
  const sources = [...new Set(values.flatMap((value) => sourcesOf(value, files)))];
  return sources.length > 2 ? `Hidden in ${sources.length} other documents` : `Hidden in ${listed(sources)}`;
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
  if (image === undefined) return <span>Part of an image</span>;
  return <canvas ref={canvasRef} role="img" aria-label="Part of an image" className="max-h-12 max-w-full rounded border border-rule" />;
}

interface ProposalGateProps {
  readonly proposals: DocumentProposals | undefined;
  /** Each document's file name, by id. */
  readonly files: ReadonlyMap<DocumentId, string>;
  /** Whether answers are taken now. */
  readonly canAnswer: boolean;
  readonly onAnswer: (keys: readonly string[], answer: ProposalAnswer) => void;
  /** The open document's pages as drawn, and their sizes, for a part of an image. */
  readonly pageImages: ReadonlyMap<PageIndex, ImageData>;
  /** By page index. */
  readonly pages: readonly PageModel[];
}

function ProposalRow({ proposal, sources, canAnswer, onAnswer, pageImages, pages }: Omit<ProposalGateProps, "proposals" | "files"> & { readonly proposal: Proposal; readonly sources: string | undefined }) {
  const [first] = proposal.places;
  const page = first === undefined ? undefined : firstPage(first);
  const name = proposal.image === undefined ? proposal.text : "Part of an image";
  return (
    <li className="flex items-start gap-2 border-t border-accent/30 px-3 py-2">
      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={() => page !== undefined && showPlace(page)}
          className="block min-h-6 max-w-full truncate text-left leading-6 hover:underline"
        >
          {first?.kind === "box" && page !== undefined ? <ImagePart image={pageImages.get(page)} box={first.box} pageWidth={pages[page]?.width ?? 1} /> : name}
        </button>
        <span className="block text-xs text-ink-muted">
          {markTypeLabel(proposal.type)} · {plural(proposal.places.length, "place")}
          {sources !== undefined && ` · in ${sources}`}
        </span>
        {proposal.typeHere !== undefined && (
          <span className="block text-xs text-ink-muted">
            Marked here as {markTypeLabel(proposal.typeHere)}, so its stand-in here will differ from the other document's.
          </span>
        )}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <button
          type="button"
          aria-label={`Hide ${name}`}
          disabled={!canAnswer}
          onClick={() => onAnswer([proposal.key], "hide")}
          className="rounded border border-ink px-2 py-0.5 text-xs enabled:hover:bg-paper-sunk disabled:opacity-40"
        >
          Hide
        </button>
        {!proposal.hideOnly && (
          <button
            type="button"
            aria-label={`Keep ${name} visible`}
            disabled={!canAnswer}
            onClick={() => onAnswer([proposal.key], "keep")}
            className="rounded px-2 py-0.5 text-xs text-ink-muted underline enabled:hover:text-ink disabled:opacity-40"
          >
            Keep visible
          </button>
        )}
      </div>
    </li>
  );
}

/**
 * The gate at the top of the Marks panel (docs/designs/phased-workbench.md, section 9): each value
 * hidden in another document that stands readable here and is not answered, with Hide and Keep
 * visible, and Hide all in its heading. A value already marked here offers Hide alone. Nothing
 * while there are none.
 */
export function ProposalGate({ proposals, files, ...row }: ProposalGateProps) {
  const headingId = useId();
  const values = proposals?.values ?? [];
  if (values.length === 0) return undefined;
  const sources = values.map((value) => listed(sourcesOf(value, files)));
  const oneSource = new Set(sources).size === 1;
  return (
    <section id={GATE_ID} aria-labelledby={headingId} className="mx-4 mb-2 rounded-md border border-accent/40 bg-accent-wash">
      <div className="flex items-center gap-2 px-3 py-2">
        <h3 id={headingId} tabIndex={-1} className="min-w-0 flex-1 font-semibold wrap-anywhere">
          {headingText(values, files)}
        </h3>
        <button
          type="button"
          aria-label={`Hide all ${plural(values.length, "value")}`}
          disabled={!row.canAnswer}
          onClick={() => row.onAnswer(values.map(({ key }) => key), "hide")}
          className="shrink-0 rounded border border-ink px-2 py-0.5 text-xs enabled:hover:bg-paper-sunk disabled:opacity-40"
        >
          Hide all
        </button>
      </div>
      <ul>
        {values.map((proposal, at) => (
          <ProposalRow key={proposal.key} proposal={proposal} sources={oneSource ? undefined : sources[at]} {...row} />
        ))}
      </ul>
    </section>
  );
}
