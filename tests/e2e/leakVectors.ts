// The entries of tests/oracle/leak-vectors.json, and how a test makes an entry's mark.
import type { Page } from "@playwright/test";
import vectors from "../oracle/leak-vectors.json" with { type: "json" };
import { drawBox, markText, type PointBox } from "./app";

export { vectors };

type Vector = (typeof vectors)[number];

function pointBox(values: readonly number[]): PointBox {
  const [x0, y0, x1, y1, ...rest] = values;
  if (x0 === undefined || y0 === undefined || x1 === undefined || y1 === undefined || rest.length > 0) {
    throw new Error(`a mark's box needs four numbers, not [${values.join(", ")}]`);
  }
  return [x0, y0, x1, y1];
}

export async function makeMark(page: Page, { mark, markType }: Vector): Promise<void> {
  if (mark === null || markType === null) throw new Error("the entry makes no mark");
  if ("select" in mark) await markText(page, mark.page, pointBox(mark.select), markType);
  else await drawBox(page, mark.page, pointBox(mark.box), markType);
}
