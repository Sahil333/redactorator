import { useEffect, useRef } from "react";
import type { PageModel, PageText } from "../engine/model/document";
import type { PageIndex } from "../engine/model/geometry";
import { rangeBoxes } from "../engine/model/pageText";
import { rangeShapes } from "./marks";
import { boxStyle, quadStyle } from "./pageGeometry";
import type { SearchMatch } from "./search";

/** A match drawn on its page, and whether it is the one stepped to. */
export interface Drawn {
  readonly match: SearchMatch;
  readonly current: boolean;
}

/** The matches each page draws, by page. */
export type Shown = ReadonlyMap<PageIndex, readonly Drawn[]>;

/**
 * One match on its page, leaning with the words of our OCR layer as a mark does. Once it is the
 * match stepped to, it is filled and kept in view, also when its page's text arrives after the step.
 */
function Match({ page, text, match, current }: { readonly page: PageModel; readonly text: PageText; readonly match: SearchMatch; readonly current: boolean }) {
  const firstRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (current) firstRef.current?.scrollIntoView({ block: "center", inline: "nearest" });
  }, [current]);
  const { boxes, quads } = rangeShapes(text, match, rangeBoxes(text, match.start, match.end));
  const styles = [...boxes.map((box) => boxStyle(page, box)), ...quads.map((quad) => quadStyle(page, quad))];
  return styles.map((style, at) => (
    <div
      key={at}
      {...(at === 0 && { ref: firstRef })}
      data-search-match={current ? "current" : ""}
      className={`absolute rounded-[1px] outline-accent ${current ? "bg-accent/35 outline-2" : "bg-accent/10 outline-[1.5px]"}`}
      style={style}
    />
  ));
}

/** The search's matches on one page, outlined in blue. */
export function SearchMatches({ page, text, drawn }: { readonly page: PageModel; readonly text: PageText | undefined; readonly drawn: readonly Drawn[] }) {
  if (text === undefined || drawn.length === 0) return null;
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0">
      {drawn.map(({ match, current }) => (
        <Match key={match.start} page={page} text={text} match={match} current={current} />
      ))}
    </div>
  );
}
