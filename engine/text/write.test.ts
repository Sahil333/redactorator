import { describe, expect, test } from "vitest";
import type { Mark } from "../model/marks";
import type { MarkType } from "../model/markTypes";
import { restoreText } from "../model/restore";
import { textTarget, type Texts } from "../model/selection";
import { emptyTable, give, writtenWith } from "../model/standIns";
import { stretchesOf } from "../model/stretches";
import { sheetPage } from "../model/textSheet";
import { checkText } from "./check";
import { layOut } from "./layout";
import { readSource } from "./source";
import { cutsOf, pseudonymisedPuts, redactedPuts, writeText } from "./write";

/** A value to hide: its text as the source has it, which place of it, and its type. */
type Hide = readonly [value: string, type: MarkType, nth?: number];

/** The marks a user would make on `source` over each of `hide`, on its laid out sheet. */
function marked(source: string, hide: readonly Hide[]) {
  const read = readSource(source);
  const texts: Texts = new Map([[sheetPage, layOut(read, (text) => text.length * 7)]]);
  const marks = hide.map(([value, type, nth = 1], index): Mark => {
    let from = -1;
    for (let n = 0; n < nth; n++) from = source.indexOf(value, from + 1);
    if (from === -1) throw new Error(`${value} is not in the text`);
    const inside = read.entries.flatMap((entry, at) => (entry.from >= from && entry.from < from + value.length ? [at] : []));
    const [start, last] = [inside[0], inside.at(-1)];
    const target = start === undefined || last === undefined ? "empty-target" : textTarget(texts, [{ page: sheetPage, start, end: last + 1 }]);
    if (typeof target === "string") throw new Error(target);
    return { id: index + 1, type, linkId: "", isNew: false, target };
  });
  return { read, texts, marks };
}

const encoder = new TextEncoder();

function redacted(source: string, hide: readonly Hide[], label = true): string {
  const { read, marks } = marked(source, hide);
  const cuts = cutsOf(read, redactedPuts(marks, label));
  const text = writeText(read, cuts);
  expect(checkText(source, cuts, encoder.encode(text))).toEqual([]);
  return text;
}

/** The pseudonymised text, and the reply with those stand-ins restored. */
function pseudonymised(source: string, hide: readonly Hide[], label = true): { readonly text: string; readonly restored: string } {
  const { read, texts, marks } = marked(source, hide);
  const found = stretchesOf(marks, { own: [], others: [] }, texts);
  if (typeof found === "string") throw new Error(found);
  const table = give(emptyTable, found.stretches);
  const puts = pseudonymisedPuts(read, found, (stretch) => writtenWith(table, stretch), label);
  if (puts === undefined) throw new Error("A stretch has no stand-in");
  const cuts = cutsOf(read, puts);
  const text = writeText(read, cuts);
  expect(checkText(source, cuts, encoder.encode(text))).toEqual([]);
  return { text, restored: restoreText(text, table.given).text };
}

describe("where hidden ranges overlap (docs/designs/text-documents.md, section 3)", () => {
  const source = "Rajesh Sharma, Delhi";
  const person: Hide = ["Rajesh Sharma", "person"];

  test.each<[string, readonly Hide[], string, string]>([
    ["a Person alone", [person], "PERSON_1, Delhi", "[PERSON], Delhi"],
    ["a Person and an Address of as many characters", [person, ["Sharma, Delhi", "address"]], "PERSON_1", "[PERSON]"],
    ["a Person and a longer Address", [["Sharma", "person"], [source, "address"]], "ADDRESS_1", "[ADDRESS]"],
    ["Redacted over a part of a Person", [person, ["Sharma", "other"]], "PERSON_1[REDACTED], Delhi", "[PERSON], Delhi"],
    ["Redacted over all of a Person", [person, ["Rajesh Sharma", "other"]], "[REDACTED], Delhi", "[REDACTED], Delhi"],
    ["Redacted over more than a Person", [person, [source, "other"]], "[REDACTED]", "[REDACTED]"],
    ["Redacted over the start of a Person", [person, ["Rajesh", "other"]], "[REDACTED]PERSON_1, Delhi", "[PERSON], Delhi"],
    ["Redacted inside a Person, whose stand-in is written once", [person, ["esh Sh", "other"]], "PERSON_1[REDACTED], Delhi", "[PERSON], Delhi"],
    ["Redacted over every letter of a Person", [person, ["Rajesh", "other"], ["Sharma", "other"]], "[REDACTED][REDACTED], Delhi", "[PERSON], Delhi"],
  ])("%s", (_name, hide, withStandIns, withLabels) => {
    expect(pseudonymised(source, hide).text).toBe(withStandIns);
    expect(redacted(source, hide)).toBe(withLabels);
  });

  test("chains of overlapping marks are one, and marks side by side are not", () => {
    expect(redacted("abcdef", [["abc", "person"], ["cde", "address"], ["ef", "email"]], false)).toBe("[REDACTED]");
    expect(redacted("abcdef", [["abc", "person"], ["def", "address"]])).toBe("[PERSON][ADDRESS]");
  });

  test("without labels every value reads as redacted, and one of the type Redacted does in both", () => {
    expect(redacted(source, [person], false)).toBe("[REDACTED], Delhi");
    expect(pseudonymised(source, [["Rajesh Sharma", "other"]]).text).toBe("[REDACTED], Delhi");
  });

  test("redacted hides the signs at a value's ends, and pseudonymised leaves them", () => {
    expect(redacted("(Sharma), Delhi", [["(Sharma),", "person"]])).toBe("[PERSON] Delhi");
    expect(pseudonymised("(Sharma), Delhi", [["(Sharma),", "person"]]).text).toBe("(PERSON_1), Delhi");
  });

  test("a mark of signs alone is removed in both", () => {
    expect(pseudonymised("a --- b", [["---", "person"]], false).text).toBe("a [REDACTED] b");
    expect(redacted("a --- b", [["---", "person"]])).toBe("a [PERSON] b");
  });
});

describe("a stand-in keeps apart from its neighbours", () => {
  test.each<[string, string, readonly Hide[], string]>([
    ["a digit after it", "Rajesh2 came", [["Rajesh", "person"]], "PERSON_1 2 came"],
    ["an underscore after it", "Rajesh_k", [["Rajesh", "person"]], "PERSON_1 _k"],
    ["a letter after it, which Restore reads past", "Sharmaji", [["Sharma", "person"]], "PERSON_1ji"],
    ["a letter before it", "MrRajesh", [["Rajesh", "person"]], "Mr PERSON_1"],
    ["an accented letter before it", "Jose\u0301Rajesh", [["Rajesh", "person"]], "Jose\u0301 PERSON_1"],
    ["a letter outside the basic plane before it", "\u{1D49C}Rajesh", [["Rajesh", "person"]], "\u{1D49C} PERSON_1"],
    ["the character that picks an emoji's look before it", "\u2764\ufe0fRajesh", [["Rajesh", "person"]], "\u2764\ufe0f PERSON_1"],
    ["a digit before it", "4Rajesh", [["Rajesh", "person"]], "4 PERSON_1"],
    ["an underscore before it", "_Rajesh", [["Rajesh", "person"]], "_ PERSON_1"],
    ["both", "a_Rajesh9", [["Rajesh", "person"]], "a_ PERSON_1 9"],
    ["another stand-in beside it", "RajeshABCPS1234F", [["Rajesh", "person"], ["ABCPS1234F", "in-pan"]], "PERSON_1 PAN_1"],
    ["signs and line ends, which need none", "(Rajesh)\nRajesh\n2", [["Rajesh", "person"], ["Rajesh", "person", 2]], "(PERSON_1)\nPERSON_1\n2"],
  ])("%s", (_name, source, hide, written) => {
    const { text, restored } = pseudonymised(source, hide);
    expect(text).toBe(written);
    // The added spaces stay, and every value is back.
    expect(restored.replaceAll(" ", "")).toBe(source.replaceAll(" ", ""));
  });

  test("[REDACTED] beside a stand-in needs none, and neither does a redacted text", () => {
    expect(pseudonymised("Sharma2", [["Sharma", "person"], ["2", "other"]]).text).toBe("PERSON_1[REDACTED]");
    expect(redacted("MrRajesh2", [["Rajesh", "person"]])).toBe("Mr[PERSON]2");
  });
});

describe("what is not hidden comes out as it came in", () => {
  test("line ends, spaces, a byte-order mark, invisible characters, accents and quote marks", () => {
    const source = "\ufeff> Dear Rajesh,\r\n\r\n>> co\u00adoperate  \t\n\n\nJose\u0301 \u{1F468}\u200d\u{1F469}\u2028end ";
    expect(redacted(source, [["Rajesh", "person"]])).toBe(source.replace("Rajesh", "[PERSON]"));
    expect(pseudonymised(source, [["Rajesh", "person"]]).text).toBe(source.replace("Rajesh", "PERSON_1"));
    expect(redacted(source, [])).toBe(source);
  });

  test("what stands inside a hidden value goes with it: an invisible character, a line end, and the marks of the line it runs onto", () => {
    expect(redacted("Ra\u200bjesh.", [["Ra\u200bjesh", "person"]])).toBe("[PERSON].");
    expect(redacted("> to Rajesh\r\n> Sharma today", [["Rajesh\r\n> Sharma", "person"]])).toBe("> to [PERSON] today");
    expect(pseudonymised("to Rajesh\n>> Sharma today", [["Rajesh\n>> Sharma", "person"]]).text).toBe("to PERSON_1 today");
  });

  test("an invisible character between a hidden name and a part of it marked Redacted goes too, and one between two values stays", () => {
    const marks: readonly Hide[] = [["Rajesh\u200bSharma", "person"], ["Sharma", "other"]];
    expect(pseudonymised("To Rajesh\u200bSharma.", marks).text).toBe("To PERSON_1[REDACTED].");
    expect(pseudonymised("To Rajesh\u200bSharma.", [["Rajesh\u200bSharma", "person"], ["Rajesh", "other"]]).text).toBe("To [REDACTED]PERSON_1.");
    expect(pseudonymised("Rajesh\u200bABCPS1234F", [["Rajesh", "person"], ["ABCPS1234F", "in-pan"]]).text).toBe("PERSON_1\u200bPAN_1");
  });

  test("a value that is the whole text, one before an emoji, and part of a word", () => {
    expect(redacted("Rajesh", [["Rajesh", "person"]])).toBe("[PERSON]");
    expect(redacted("\u{1F64F}Rajesh\u{1F44D}\u{1F3FD}", [["Rajesh", "person"]])).toBe("\u{1F64F}[PERSON]\u{1F44D}\u{1F3FD}");
    expect(redacted("Sharmaji", [["harm", "person"]])).toBe("S[PERSON]aji");
  });

  test("a value over a wrap is hidden whole, and nothing is written for the wrap", () => {
    const source = `${"The officer has considered the submissions. ".repeat(2)}Card 4111 1111 1111 1111 of ${"a".repeat(80)}.`;
    expect(redacted(source, [["4111 1111 1111 1111", "payment-card"]])).toBe(source.replace("4111 1111 1111 1111", "[PAYMENT CARD]"));
  });
});

test("ranges that don't fit the text are never written", () => {
  const read = readSource("Rajesh Sharma");
  expect(() => cutsOf(read, [{ start: 0, end: 99, text: "" }])).toThrow();
  expect(() => cutsOf(read, [{ start: 0, end: 6, text: "" }, { start: 3, end: 9, text: "" }])).toThrow();
});
