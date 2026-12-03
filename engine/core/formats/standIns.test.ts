import { describe, expect, test } from "vitest";
import { emptyTable, give, isStandIn, link, split, type StandIn, type StandInTable } from "../../model/standIns";
import { parseStandIns, standInsJson } from "./standIns";

const jane = { standIn: "PERSON_1", type: "person", key: "jane roe", text: "Jane Roe" };
const short = { standIn: "PERSON_2", type: "person", key: "j roe", text: "J. Roe" };
const mail = { standIn: "EMAIL_1", type: "email", key: "jane@example.com", text: "jane@example.com" };
const linkShort = { type: "person", key: "j roe", standIn: "PERSON_1" };

/** The file's text as a build writes it, with `fields` in place of its own. */
const file = (fields: Record<string, unknown>) => JSON.stringify({ format: "redactorator-stand-ins", version: 1, given: [jane, short, mail], links: [linkShort], ...fields });

describe("parseStandIns", () => {
  test("reads a file that holds records and links", () => {
    expect(parseStandIns(file({}))).toEqual({ given: [jane, short, mail], links: [linkShort] });
  });

  test("reads back what it wrote, byte for byte", () => {
    const table = parseStandIns(file({}));
    if (typeof table === "string") throw new Error(table);
    const written = standInsJson(table);
    expect(written).toBe(file({}));
    const again = parseStandIns(written);
    if (typeof again === "string") throw new Error(again);
    expect(standInsJson(again)).toBe(written);
  });

  test("refuses a file of a later version as newer, never guessing at it", () => {
    expect(parseStandIns(file({ version: 2 }))).toBe("newer");
  });

  test.each([
    ["text that is not JSON", "{ given: ["],
    ["another format", file({ format: "redactorator-project" })],
    ["no version", file({ version: undefined })],
    ["version 0", file({ version: 0 })],
    ["a record with no text", file({ given: [{ ...jane, text: undefined }] })],
    ["a record with an empty key", file({ given: [{ ...jane, key: "" }] })],
    ["a link with no type", file({ links: [{ ...linkShort, type: undefined }] })],
    ["no links", file({ links: undefined })],
  ])("refuses %s as damaged", (_, text) => {
    expect(parseStandIns(text)).toBe("damaged");
  });

  test.each([
    ["a stand-in listed twice in given", { given: [jane, { ...mail, standIn: "PERSON_1", type: "person" }], links: [] }],
    ["a key and type listed twice in given", { given: [jane, { ...jane, standIn: "PERSON_2" }], links: [] }],
    ["a stand-in not of the form CODE_n", { given: [{ ...jane, standIn: "PERSON_01" }], links: [] }],
    ["a stand-in with a one-letter code", { given: [{ ...jane, standIn: "P_1" }], links: [] }],
    ["two records of one type with different codes", { given: [jane, { ...short, standIn: "NAME_2" }], links: [] }],
    ["a key and type listed twice in links", { links: [linkShort, linkShort] }],
    ["a link whose stand-in has no record", { links: [{ ...linkShort, standIn: "PERSON_9" }] }],
    ["a link whose type differs from its stand-in's record", { given: [jane, short, mail, { ...mail, standIn: "EMAIL_2", key: "j roe" }], links: [{ type: "email", key: "j roe", standIn: "PERSON_1" }] }],
    ["a link for a key and type with no record", { links: [{ ...linkShort, key: "jr" }] }],
    ["a link to a stand-in whose own value is linked", { links: [linkShort, { type: "person", key: "jane roe", standIn: "PERSON_2" }] }],
    ["a link of a value to its own stand-in", { links: [{ type: "person", key: "jane roe", standIn: "PERSON_1" }] }],
  ])("refuses %s", (_, fields) => {
    expect(parseStandIns(file(fields))).toBe("damaged");
  });
});

describe("a table that a link or a split made", () => {
  const as = (text: string): StandIn => {
    if (!isStandIn(text)) throw new Error(text);
    return text;
  };
  const made = (table: StandInTable | string) => {
    if (typeof table === "string") throw new Error(table);
    return table;
  };
  const values = ["Jane Roe", "J. Roe", "Ms Roe", "Bob"].map((text) => ({ type: "person", key: text.toLowerCase(), text }));
  const start = give(emptyTable, values);

  test("is read back as it was written", () => {
    const once = made(link(start, as("PERSON_2"), [as("PERSON_3")]));
    const twice = made(link(once, as("PERSON_1"), [as("PERSON_2"), as("PERSON_4")]));
    const splitOff = made(split(twice, { type: "person", key: "ms roe" }));
    for (const table of [once, twice, splitOff]) expect(parseStandIns(standInsJson(table))).toEqual(table);
  });
});
