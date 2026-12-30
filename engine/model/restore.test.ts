// The matcher's table (docs/designs/pseudonyms-and-restore.md, Technical Plan, section 7, and D17):
// for each rule, replies it must restore and replies it must leave as they are.
import { describe, expect, test } from "vitest";
import { restoreText } from "./restore";
import { isStandIn, type StandInRecord } from "./standIns";

function record(standIn: string, text: string): Pick<StandInRecord, "standIn" | "text"> {
  if (!isStandIn(standIn)) throw new Error(`Not a stand-in: ${standIn}`);
  return { standIn, text };
}

const given = [
  record("PERSON_1", "Jane Roe"),
  record("PERSON_10", "Sam Okafor"),
  record("PERSON_15", "Ada Lin"),
  record("ACCOUNT_1", "12-34-56"),
  record("USACCOUNT_1", "9876543210"),
];

/** Each reply, and what it restores to with `given`. */
const restores: readonly (readonly [string, string])[] = [
  // Its own characters, with capitals or small letters.
  ["PERSON_1", "Jane Roe"],
  ["person_1", "Jane Roe"],
  ["Person_1", "Jane Roe"],
  ["pErSoN_1", "Jane Roe"],
  // A backslash before the underscore, as markdown writes it.
  ["PERSON\\_1", "Jane Roe"],
  ["**PERSON\\_1**'s lease ends in May", "**Jane Roe**'s lease ends in May"],
  // One line break inside, a line feed or a carriage return with a line feed, not between two digits.
  ["PER\nSON_1", "Jane Roe"],
  ["PERSON\n_1", "Jane Roe"],
  ["PERSON\n\\_1", "Jane Roe"],
  ["PERSON_\n1", "Jane Roe"],
  ["PERSON_\r\n1", "Jane Roe"],
  ["PER\r\nSON_10", "Sam Okafor"],
  ["the lease of PERSON_1\n5 days ago", "the lease of Jane Roe\n5 days ago"],
  ["the lease of PERSON_1\r\n5 days ago", "the lease of Jane Roe\r\n5 days ago"],
  // A space is no line break: the matcher for values would read this as PERSON_15.
  ["PERSON_1 5 years", "Jane Roe 5 years"],
  // The text's two edges, and the line endings around it, as they were.
  ["a\r\nPERSON_1\r\nb\n", "a\r\nJane Roe\r\nb\n"],
  // Markdown emphasis: one or two underscores, or asterisks, around it.
  ["_PERSON_1_", "_Jane Roe_"],
  ["__PERSON_1__", "__Jane Roe__"],
  ["___PERSON_1___", "___Jane Roe___"],
  ["*PERSON_1*", "*Jane Roe*"],
  ["***PERSON_1***", "***Jane Roe***"],
  ["\\_PERSON_1\\_", "\\_Jane Roe\\_"],
  ["Ask __PERSON_10__.", "Ask __Sam Okafor__."],
  // A possessive, brackets, quotes and punctuation.
  ["PERSON_1's", "Jane Roe's"],
  ["PERSON_1’s", "Jane Roe’s"],
  ["(PERSON_1)", "(Jane Roe)"],
  ["[PERSON_1]", "[Jane Roe]"],
  ["{PERSON_1}", "{Jane Roe}"],
  ["<PERSON_1>", "<Jane Roe>"],
  ['"PERSON_1"', '"Jane Roe"'],
  ["'PERSON_1'", "'Jane Roe'"],
  ["“PERSON_1”", "“Jane Roe”"],
  ["«PERSON_1»", "«Jane Roe»"],
  ["`PERSON_1`", "`Jane Roe`"],
  ["PERSON_1.", "Jane Roe."],
  ["PERSON_1, PERSON_10; PERSON_15:", "Jane Roe, Sam Okafor; Ada Lin:"],
  ["PERSON_1-related", "Jane Roe-related"],
  ["PERSON_1/PERSON_10", "Jane Roe/Sam Okafor"],
  // The longer stand-in wins, and PERSON_1 is never read inside PERSON_10 or PERSON_15.
  ["PERSON_10", "Sam Okafor"],
  ["PERSON_15", "Ada Lin"],
  ["PERSON_1, PERSON_10 and PERSON_15", "Jane Roe, Sam Okafor and Ada Lin"],
  ["PERSON_1\n0", "Jane Roe\n0"],
  // A code that ends another code.
  ["USACCOUNT_1", "9876543210"],
  ["ACCOUNT_1", "12-34-56"],
  ["ACCOUNT_1 and USACCOUNT_1", "12-34-56 and 9876543210"],
  // Next to text that is not a letter, a digit or an underscore, in any script.
  ["Ж PERSON_1 Ж", "Ж Jane Roe Ж"],
  ["日PERSON_1", "日PERSON_1"],
  // A letter or an accent right after the number, in any script: the stand-in is the start of a
  // word, as when the user hides "Jane Roe" in "Jane Roeji".
  ["PERSON_1ji, namaste", "Jane Roeji, namaste"],
  ["person_1x", "Jane Roex"],
  ["PERSON_10ji and PERSON_1ji", "Sam Okaforji and Jane Roeji"],
  ["PERSON_1Ж", "Jane RoeЖ"],
  ["PERSON_1जी", "Jane Roeजी"],
  ["PERSON_1\u0301", "Jane Roe\u0301"],
];

/** Replies shaped like stand-ins, or holding one, that restore nothing. */
const leftAlone: readonly string[] = [
  // Inside a longer stand-in, or a longer word.
  "MY_PERSON_1",
  "MY__PERSON_1",
  "x_PERSON_1",
  "x__PERSON_1",
  "PERSON_1_2",
  "PERSON_1__x",
  "PERSON_1_x",
  "xPERSON_1",
  "xPERSON_1ji",
  "1PERSON_1",
  // A digit of another script goes on the number.
  "PERSON_1२",
  "éPERSON_1",
  "éPERSON_1",
  "PERSON_150",
  "PERSON_150x",
  "PERSON_100",
  // A code that ends another code, when only the shorter one was given.
  "USPERSON_1",
  // A space or a hyphen in place of the underscore.
  "PERSON 1",
  "PERSON-1",
  "PERSON_ 1",
  "PERSON _1",
  // A number with a leading zero is no stand-in.
  "PERSON_01",
  // More than one line break, a line break with a space, a carriage return alone, and a line break
  // between the backslash and the underscore. A line break between two digits is in the tests below.
  "PER\nSON\n_1",
  "PERSON_\n\n1",
  "PERSON_\n 1",
  "PERSON\r_1",
  "PERSON\\\n_1",
  // Shaped like a stand-in, but the project gave none such.
  "PERSON_9",
  "PHONE_1",
  "ADDRESS_1",
  "PERSON_",
  "_1",
];

describe("restoreText", () => {
  test.each(restores)("%j restores to %j", (reply, restored) => {
    expect(restoreText(reply, given).text).toBe(restored);
  });

  test.each(leftAlone)("%j is left as it is", (reply) => {
    expect(restoreText(reply, given)).toEqual({ text: reply, ranges: [], count: 0 });
  });

  test("PERSON_1 at the end of a line before a digit is not PERSON_15 when only PERSON_15 was given", () => {
    expect(restoreText("PERSON_1\n5 days", [record("PERSON_15", "Ada Lin")]).count).toBe(0);
  });

  test("returns the ranges of the restored values in the restored text, and their count", () => {
    const reply = "**PERSON\\_1**'s lease, and PERSON_9 with\r\nperson_10.";
    const restored = restoreText(reply, given);

    expect(restored.text).toBe("**Jane Roe**'s lease, and PERSON_9 with\r\nSam Okafor.");
    expect(restored.count).toBe(2);
    expect(restored.ranges.map(({ start, end }) => restored.text.slice(start, end))).toEqual(["Jane Roe", "Sam Okafor"]);
  });

  test("a reply with no stand-in, or a table with no record, restores nothing", () => {
    expect(restoreText("", given)).toEqual({ text: "", ranges: [], count: 0 });
    expect(restoreText("PERSON_1", [])).toEqual({ text: "PERSON_1", ranges: [], count: 0 });
  });
});
