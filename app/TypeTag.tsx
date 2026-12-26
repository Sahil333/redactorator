import { use } from "react";
import type { PageModel } from "../engine/model/document";
import type { Box } from "../engine/model/geometry";
import { markTypeLabel, type MarkType } from "../engine/model/markTypes";
import { PageScale } from "./pageGeometry";
import { crossArea } from "./PlaceCross";

interface TypeTagProps {
  readonly page: PageModel;
  /** The first box here of the mark or found value, in which the tag is drawn. */
  readonly box: Box | undefined;
  readonly type: MarkType;
  /** The background class of its outline's colour. */
  readonly colour: string;
}

/**
 * The type of a mark drawn stronger, or of a found value pointed at or selected, on a tag above the
 * start of its first box. Where the tag has no room before the cross above the box's end, or the
 * page's side, it starts further left, but never off the page: the space before it shrinks.
 */
export function TypeTag({ page, box, type, colour }: TypeTagProps) {
  const scale = use(PageScale);
  if (box === undefined) return null;
  const { left, top } = crossArea(page, box, scale);
  const start = box.x0 * scale;
  return (
    <span className="absolute bottom-full mb-px flex" style={{ left: -start, width: top < box.y0 * scale ? left : page.width * scale }}>
      <span style={{ flexBasis: start - 1.5 }} />
      <span data-type-tag="" className={`max-w-40 shrink-0 truncate rounded-t-sm px-1 py-px text-[10px] leading-3 font-medium text-white ${colour}`}>
        {markTypeLabel(type)}
      </span>
    </span>
  );
}
