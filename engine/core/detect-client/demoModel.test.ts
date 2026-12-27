import { expect, test } from "vitest";
import { isPageIndex } from "../../model/geometry";
import { demoModel } from "./demoModel";

const page = (text: string) => {
  const index = 0;
  if (!isPageIndex(index)) throw new Error("not a page index");
  return { index, chars: [...text] };
};
const demo = demoModel([{ title: "Letter of engagement", values: [{ label: "Town", text: "Bath", kind: "address" }] }]);

async function found(text: string) {
  const hits: string[] = [];
  const { ended } = await demo.run({ kinds: ["address"], pages: [page(text)], onReady: () => undefined, onPage: (_, each) => hits.push(...each.map((hit) => hit.text)) });
  return { ended, hits };
}

test("the demo's model finds the demo's values after their labels", async () => {
  expect(await found("Letter of engagement\nBath\nTown\nBath")).toEqual({ ended: "finished", hits: ["Bath"] });
});

test("the demo's model never says that it read another document", async () => {
  expect(await found("Statement\nTown\nBath")).toEqual({ ended: "model-missing", hits: [] });
});
