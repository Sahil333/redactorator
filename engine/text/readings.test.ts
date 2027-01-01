// How a text's known values are found in either reading of it, and what a place found so marks
// (docs/designs/text-documents.md, section 3, "Two readings").
import { describe, expect, test } from "vitest";
import type { PageText } from "../model/document";
import { markedText, markKey, type Mark } from "../model/marks";
import { keyOf } from "../model/match";
import { ownEntries, rangeBoxes, secondReading, textPlaces, workerChars } from "../model/pageText";
import { selectedTarget } from "../model/selection";
import { settle } from "../model/settle";
import { textTargetAt } from "../model/spread";
import { stretchesOf, stretchValues } from "../model/stretches";
import { lostPieces, reanchor } from "../model/textAnchor";
import { sheetPage } from "../model/textSheet";
import { layOut } from "./layout";
import { readSource } from "./source";

const ZERO_WIDTH_SPACE = "\u200b";

const page = sheetPage;
const laidOut = (source: string, letter = 7): PageText => layOut(readSource(source), (text) => text.length * letter);

/** What the source has at each place `value` is found. */
function found(source: string, value: string): string[] {
  const { entries } = readSource(source);
  return textPlaces([laidOut(source)])(keyOf(value)).map(({ start, end }) => source.slice(entries[start]?.from, entries[end - 1]?.to));
}

/** The mark that spreading makes of `value` where it finds it first. */
function spreadMark(text: PageText, value: string): Mark {
  const key = keyOf(value);
  const [place] = textPlaces([text])(key);
  const target = place && textTargetAt(text, { ...place, page, key });
  if (target === undefined) throw new Error(`${value} is not found`);
  return { id: 1, type: "person", linkId: "", isNew: false, target };
}

describe("a known value is found", () => {
  const name = "Rajesh Sharma";
  test.each([
    ["with only an invisible character between it and the next word", `Rajesh Sharma${ZERO_WIDTH_SPACE}Director`, name, "Rajesh Sharma"],
    ["with only an invisible character between it and the word before", `Director${ZERO_WIDTH_SPACE}Rajesh Sharma`, name, "Rajesh Sharma"],
    ["with an invisible character inside a word of it", `Ra${ZERO_WIDTH_SPACE}jesh Sharma`, name, `Ra${ZERO_WIDTH_SPACE}jesh Sharma`],
    ["right after an emoji with a character that picks its look", "\u2764\ufe0fRajesh Sharma", name, "Rajesh Sharma"],
    ["right after a keycap", "1\ufe0f\u20e3Rajesh Sharma", name, "Rajesh Sharma"],
    ["with a soft hyphen inside it", "rajesh\u00adsharma@example.com", "rajeshsharma@example.com", "rajesh\u00adsharma@example.com"],
    ["with an invisible character for its space", `Rajesh${ZERO_WIDTH_SPACE}Sharma`, name, `Rajesh${ZERO_WIDTH_SPACE}Sharma`],
    ["over a line end", "Rajesh\r\nSharma", name, "Rajesh\r\nSharma"],
    ["over a quoted line", "Rajesh\n> Sharma", name, "Rajesh\n> Sharma"],
    ["over a line quoted twice", "Rajesh\n>> Sharma", name, "Rajesh\n>> Sharma"],
  ])("%s", (_name, place, value, whole) => {
    expect(found(`Dear ${place}, reply.`, value)).toEqual([whole]);
  });

  test("at every place, whichever reading finds it", () => {
    const places = [`Ra${ZERO_WIDTH_SPACE}jesh Sharma`, "Rajesh Sharma", `Rajesh${ZERO_WIDTH_SPACE}Sharma`];
    expect(found(places.join(" and "), name)).toEqual(places);
  });

  test("at the start of a quoted first line", () => {
    expect(found("> Rajesh Sharma wrote", "Rajesh Sharma")).toEqual(["Rajesh Sharma"]);
  });

  test("once, where both readings find it", () => {
    expect(found(`Rajesh Sharma and co${ZERO_WIDTH_SPACE}operate`, "Rajesh Sharma")).toEqual(["Rajesh Sharma"]);
  });

  test("inside words, once a part of one is marked, also before a letter with a vowel sign", () => {
    const text = laidOut("\u0930\u093e\u091c\u0947\u0936\u091c\u0940 and \u0930\u093e\u091c\u0947\u0936\u091c\u0940");
    const target = selectedTarget(new Map([[page, text]]), [{ page, start: 0, end: 3 }]);
    if (typeof target === "string") throw new Error(target);
    const key = markKey({ target }) ?? "";
    expect(target.cut).toBe("end");
    expect(textPlaces([text])(key)).toHaveLength(2);
  });

  test("and a number over a line end is not, as in a PDF", () => {
    expect(found("4111 1111\n1111 1111", "4111 1111 1111 1111")).toEqual([]);
  });
});

describe("a place found with an invisible character for its space", () => {
  const text = laidOut(`Dear Rajesh${ZERO_WIDTH_SPACE}Sharma, reply.`);
  const mark = spreadMark(text, "Rajesh Sharma");
  const texts = new Map([[page, text]]);

  test("is a mark of the value it was found as, so that it is not found again", () => {
    expect(markKey(mark)).toBe(keyOf("Rajesh Sharma"));
    expect(markedText([mark], { key: keyOf("Rajesh Sharma"), page, start: 5, end: 17 })).toBe(true);
    expect(mark.target.kind === "text" && lostPieces(mark.target, texts)).toEqual([]);
  });

  test("is written with that value's stand-in", () => {
    const stretches = stretchesOf([mark], { own: [], others: [] }, texts);
    const values = stretchValues([mark], { own: [], others: [] }, texts);
    if (typeof stretches === "string" || typeof values === "string") throw new Error("The mark is lost");
    expect(stretches.stretches).toMatchObject([{ key: keyOf("Rajesh Sharma"), text: "Rajesh Sharma", ranges: [{ start: 5, end: 17 }] }]);
    expect(values).toMatchObject([{ key: keyOf("Rajesh Sharma"), text: "Rajesh Sharma" }]);
  });

  test("settles as the value, when Auto finds it", () => {
    const hit = { page, start: 5, end: 17, text: "Rajesh Sharma", identifier: "person", evidence: [{ kind: "format", level: "format" }], rule: "name", recognizer: "pattern" } as const;
    const settled = settle({ texts: [text], stages: [{ stage: "patterns", hits: [hit], changes: new Map() }], marks: [], visible: [], shown: [], rejected: [], lost: new Set(), asked: new Set(), elsewhere: new Map() });
    expect(settled.unreadable).toEqual([]);
    expect(settled.marks.map(markKey)).toEqual([keyOf("Rajesh Sharma")]);
  });
});

describe("the second reading", () => {
  test("has a space at each gap, and gives a range back as the page's own entries", () => {
    const reading = secondReading(laidOut(`Ab${ZERO_WIDTH_SPACE}cd`));
    if (reading === undefined) throw new Error("No second reading");
    expect(workerChars(reading.text).join("")).toBe("Ab cd");
    expect(ownEntries(reading, 0, 2)).toEqual({ start: 0, end: 2 });
    expect(ownEntries(reading, 3, 5)).toEqual({ start: 2, end: 4 });
    expect(ownEntries(reading, 0, 5)).toEqual({ start: 0, end: 4 });
    // An added space at an end is no entry's.
    expect(ownEntries(reading, 0, 3)).toEqual({ start: 0, end: 2 });
    expect(ownEntries(reading, 2, 5)).toEqual({ start: 2, end: 4 });
    expect(ownEntries(reading, 2, 3)).toBeUndefined();
  });

  test("is none for a text with no gap", () => {
    expect(secondReading(laidOut("Rajesh Sharma"))).toBeUndefined();
  });
});

describe("a mark once the text is laid out again", () => {
  const source = `${"The officer ".repeat(8)}Rajesh Sharma`;
  const mark = spreadMark(laidOut(source), "Rajesh Sharma");
  const target = mark.target.kind === "text" ? mark.target : undefined;
  if (target === undefined) throw new Error("No text mark");

  test("keeps its offsets and takes its new boxes", () => {
    const wider = laidOut(source, 9);
    const again = reanchor(target, new Map([[page, wider]]));
    if (again === "lost") throw new Error("The mark is lost");
    expect(again.pieces[0].start).toBe(target.pieces[0].start);
    expect(again.pieces[0].boxes).not.toEqual(target.pieces[0].boxes);
    expect(again.pieces[0].boxes).toEqual(rangeBoxes(wider, target.pieces[0].start, target.pieces[0].end));
  });

  test("is the same where nothing moved, and lost where its offsets read otherwise", () => {
    expect(reanchor(target, new Map([[page, laidOut(source)]]))).toBe(target);
    expect(reanchor(target, new Map([[page, laidOut(`A${source}`)]]))).toBe("lost");
  });
});
