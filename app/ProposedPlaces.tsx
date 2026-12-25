import { useState } from "react";
import type { DocumentProposals } from "../engine/api/state";
import type { PageModel, PageText } from "../engine/model/document";
import type { Box } from "../engine/model/geometry";
import { markPages, type MarkTarget } from "../engine/model/marks";
import { markShapes } from "./marks";
import { boxStyle, quadStyle } from "./pageGeometry";

/** A place of a value hidden in another document, readable in the open one: the value's key and the place. */
export interface ProposedPlace {
  readonly key: string;
  readonly target: MarkTarget;
}

/** The open document's proposed places, and the one stepped to from the gate, while one is. */
export interface Proposed {
  readonly places: readonly ProposedPlace[];
  readonly shown: ProposedPlace | undefined;
}

/** The place stepped to from the gate, and how a step changes it. */
export interface ProposedStep {
  readonly shown: ProposedPlace | undefined;
  readonly onShow: (place: ProposedPlace) => void;
}

/**
 * The open document's proposed places, for its pages while they are the original ones, and the one
 * stepped to from the gate, which the page draws stronger.
 */
export function useProposed(proposals: DocumentProposals | undefined, original: boolean): { readonly proposed: Proposed | undefined; readonly step: ProposedStep } {
  const [shown, onShow] = useState<ProposedPlace | undefined>(undefined);
  const values = original ? (proposals?.values ?? []) : [];
  const proposed = values.length === 0 ? undefined : { places: values.flatMap(({ key, places }) => places.map((target) => ({ key, target }))), shown };
  return { proposed, step: { shown, onShow } };
}

const sameBox = (a: Box, b: Box) => a.x0 === b.x0 && a.y0 === b.y0 && a.x1 === b.x1 && a.y1 === b.y1;

/** Whether two places are one: `byPlace` ranks boxes on a page alike, so it cannot tell them apart. */
export function samePlace(a: ProposedPlace, b: ProposedPlace): boolean {
  if (a.key !== b.key) return false;
  const [one, other] = [a.target, b.target];
  if (one.kind === "box" || other.kind === "box") return one.kind === "box" && other.kind === "box" && one.page === other.page && sameBox(one.box, other.box);
  return one.pieces[0].page === other.pieces[0].page && one.pieces[0].start === other.pieces[0].start;
}

/** The proposed places on one page, each outlined faintly, and the one stepped to drawn stronger. */
export function ProposedPlaces({ page, text, proposed }: { readonly page: PageModel; readonly text: PageText | undefined; readonly proposed: Proposed }) {
  const here = proposed.places.filter(({ target }) => markPages(target).includes(page.index));
  if (here.length === 0) return null;
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0">
      {here.flatMap((place, at) => {
        const current = proposed.shown !== undefined && samePlace(place, proposed.shown);
        const { boxes, quads } = markShapes(place.target, page.index, text);
        return [...boxes.map((box) => boxStyle(page, box)), ...quads.map((quad) => quadStyle(page, quad))].map((style, part) => (
          <div
            key={`${at}-${part}`}
            data-proposed={current ? "current" : ""}
            className={`absolute rounded-[1px] ${current ? "bg-accent/25 outline-2 outline-accent" : "outline-[1.5px] outline-accent/70 outline-dashed"}`}
            style={style}
          />
        ));
      })}
    </div>
  );
}
