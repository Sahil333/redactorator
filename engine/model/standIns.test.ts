import { describe, expect, test } from "vitest";
import schema from "../../dataset/ground-truth.schema.json";
import { customMarkType } from "./markTypes";
import { builtInCodes, emptyTable, give, isStandIn, link, nextNumber, parseStandIn, spellings, split, typeCode, writtenWith, type StandIn, type StandInTable } from "./standIns";

function standIn(text: string): StandIn {
  if (!isStandIn(text)) throw new Error("Not a stand-in");
  return text;
}

const jane = { type: "person", key: "jane roe", text: "Jane Roe" };
const bob = { type: "person", key: "bob", text: "Bob" };
const mail = { type: "email", key: "jane@example.com", text: "jane@example.com" };

describe("the form of a stand-in", () => {
  test("is a code of two to sixteen letters A to Z, an underscore and a number with no leading zero", () => {
    expect(parseStandIn("PERSON_1")).toEqual({ code: "PERSON", number: 1 });
    expect(parseStandIn("IP_12")).toEqual({ code: "IP", number: 12 });
    expect(parseStandIn("ABCDEFGHIJKLMNOP_3")).toEqual({ code: "ABCDEFGHIJKLMNOP", number: 3 });
    for (const text of ["P_1", "ABCDEFGHIJKLMNOPQ_1", "PERSON_0", "PERSON_01", "person_1", "PERSON1", "PERSON_", "PER_SON_1", "PERSON_1 ", "PÉRSON_1", "PERSON_99999999999999999999"]) {
      expect(parseStandIn(text)).toBeUndefined();
    }
  });
});

describe("the code table", () => {
  const types = [...schema.$defs.generalType.oneOf, ...schema.$defs.identifierType.oneOf].map((type) => type.const);

  test("gives every type of the schema but Redacted a code, and no other", () => {
    expect(types).toHaveLength(78);
    expect(types.filter((type) => !builtInCodes.has(type))).toEqual(["other"]);
    expect([...builtInCodes.keys()].filter((type) => !types.includes(type))).toEqual([]);
  });

  test("gives no two types one code, and each code has the form", () => {
    const codes = [...builtInCodes.values()];
    expect(new Set(codes).size).toBe(77);
    for (const code of codes) {
      expect(code).toMatch(/^[A-Z]{2,16}$/);
      expect(code).not.toMatch(/^TYPE[A-Z]+$/);
      expect(parseStandIn(`${code}_1`)).toEqual({ code, number: 1 });
    }
  });
});

describe("a custom type's code", () => {
  const custom = (name: string) => customMarkType(name).id;

  test("is its name's letters A to Z in capitals, cut to sixteen", () => {
    expect(typeCode(emptyTable, custom("Client name 2"))).toBe("CLIENTNAME");
    expect(typeCode(emptyTable, custom("Straße"))).toBe("STRAE");
    expect(typeCode(emptyTable, custom("A very long type name indeed"))).toBe("AVERYLONGTYPENAM");
  });

  test("is the first free of TYPEA onwards when the letters are too few, a built-in code, reserved or another custom type's", () => {
    expect(typeCode(emptyTable, custom("é 1"))).toBe("TYPEA");
    expect(typeCode(emptyTable, custom("Person"))).toBe("TYPEA");
    expect(typeCode(emptyTable, custom("Type B"))).toBe("TYPEA");
    const table = give(emptyTable, [
      { type: custom("Matter"), key: "a", text: "A" },
      { type: custom("matter!"), key: "b", text: "B" },
      { type: custom("x"), key: "c", text: "C" },
    ]);
    expect(table.given.map((record) => record.standIn)).toEqual(["MATTER_1", "TYPEA_1", "TYPEB_1"]);
  });

  test("runs past TYPEZ to TYPEAA", () => {
    const given = Array.from({ length: 26 }, (_, at) => ({ standIn: standIn(`TYPE${String.fromCharCode(65 + at)}_1`), type: custom(`t${at}`), key: "k", text: "K" }));
    expect(typeCode({ given, links: [] }, custom("1"))).toBe("TYPEAA");
  });

  test("is fixed by the type's first record", () => {
    const table: StandInTable = { given: [{ standIn: standIn("TYPEA_1"), type: custom("Matter"), key: "a", text: "A" }], links: [] };
    expect(typeCode(table, custom("Matter"))).toBe("TYPEA");
    expect(give(table, [{ type: custom("Matter"), key: "b", text: "B" }]).given.at(-1)?.standIn).toBe("TYPEA_2");
  });

  test("Redacted, and a type that is neither built in nor custom, have none", () => {
    expect(typeCode(emptyTable, "other")).toBeUndefined();
    expect(typeCode(emptyTable, "not-a-type")).toBeUndefined();
    expect(give(emptyTable, [{ type: "other", key: "x", text: "x" }])).toBe(emptyTable);
  });
});

describe("giving stand-ins", () => {
  test("gives them in the order the values are asked for, one per key and type", () => {
    const table = give(emptyTable, [jane, mail, bob, jane]);
    expect(table.given).toEqual([
      { standIn: "PERSON_1", ...jane },
      { standIn: "EMAIL_1", ...mail },
      { standIn: "PERSON_2", ...bob },
    ]);
  });

  test("keeps a record after its value is no longer asked for", () => {
    const first = give(emptyTable, [jane, bob]);
    const second = give(first, [bob]);
    expect(second).toBe(first);
    expect(writtenWith(second, jane)).toBe("PERSON_1");
  });

  test("writes a value asked for again with the stand-in it had", () => {
    const first = give(emptyTable, [jane]);
    const again = give(give(first, [bob]), [mail, jane]);
    expect(writtenWith(again, jane)).toBe("PERSON_1");
    expect(again.given.filter((record) => record.key === jane.key)).toHaveLength(1);
  });

  test("never gives a stand-in twice: numbers go on from the highest given, gaps included", () => {
    const table: StandInTable = { given: [{ standIn: standIn("PERSON_5"), ...bob }], links: [] };
    expect(nextNumber(table, "PERSON")).toBe(6);
    expect(nextNumber(table, "EMAIL")).toBe(1);
    const more = give(table, [jane, { ...jane, type: "address" }, { ...bob, key: "bobby", text: "Bobby" }]);
    expect(more.given.map((record) => record.standIn)).toEqual(["PERSON_5", "PERSON_6", "ADDRESS_1", "PERSON_7"]);
    expect(new Set(more.given.map((record) => record.standIn)).size).toBe(more.given.length);
  });

  test("gives no record when the next number would pass the safe integers", () => {
    const table: StandInTable = { given: [{ standIn: standIn(`PERSON_${Number.MAX_SAFE_INTEGER}`), ...bob }], links: [] };
    expect(give(table, [jane])).toBe(table);
  });

  test("gives a value of a new type a new stand-in, and keeps its old record", () => {
    const first = give(emptyTable, [jane]);
    const retyped = give(first, [{ ...jane, type: "address" }]);
    expect(retyped.given.map((record) => record.standIn)).toEqual(["PERSON_1", "ADDRESS_1"]);
    expect(writtenWith(retyped, jane)).toBe("PERSON_1");
  });
});

describe("what a table works out", () => {
  const table: StandInTable = {
    given: [
      { standIn: standIn("PERSON_1"), ...jane },
      { standIn: standIn("PERSON_2"), type: "person", key: "j roe", text: "J. Roe" },
      { standIn: standIn("PERSON_3"), ...bob },
    ],
    links: [{ type: "person", key: "j roe", standIn: standIn("PERSON_1") }],
  };

  test("writes a linked value with its link's stand-in", () => {
    expect(writtenWith(table, { type: "person", key: "j roe" })).toBe("PERSON_1");
    expect(writtenWith(table, bob)).toBe("PERSON_3");
    expect(writtenWith(table, mail)).toBeUndefined();
  });

  test("lists a stand-in's spellings, its own first", () => {
    expect(spellings(table, standIn("PERSON_1"))).toEqual([
      { key: "jane roe", text: "Jane Roe" },
      { key: "j roe", text: "J. Roe" },
    ]);
    expect(spellings(table, standIn("PERSON_3"))).toEqual([{ key: "bob", text: "Bob" }]);
    expect(spellings(table, standIn("PERSON_9"))).toEqual([]);
  });
});

describe("linking and splitting off", () => {
  const short = { type: "person", key: "j roe", text: "J. Roe" };
  const ms = { type: "person", key: "ms roe", text: "Ms Roe" };
  /** PERSON_1 Jane Roe, PERSON_2 J. Roe, PERSON_3 Ms Roe, PERSON_4 Bob, EMAIL_1. */
  const table = give(emptyTable, [jane, short, ms, bob, mail]);
  const texts = (from: StandInTable, of: string) => spellings(from, standIn(of)).map(({ text }) => text);
  /** The table `link` makes, failing the test on a refusal. */
  function linked(from: StandInTable, survivor: string, others: readonly string[]): StandInTable {
    const made = link(from, standIn(survivor), others.map(standIn));
    if (typeof made === "string") throw new Error(made);
    return made;
  }
  /** Whether no value is linked to a stand-in whose own value is linked away. */
  const unchained = (from: StandInTable) =>
    from.links.every((each) => {
      const own = from.given.find((record) => record.standIn === each.standIn);
      return own !== undefined && writtenWith(from, own) === each.standIn;
    });

  test("writes every value of the others with the survivor, and changes no record", () => {
    const after = linked(table, "PERSON_1", ["PERSON_2"]);
    expect(after.given).toBe(table.given);
    expect(writtenWith(after, short)).toBe("PERSON_1");
    expect(writtenWith(after, jane)).toBe("PERSON_1");
    expect(texts(after, "PERSON_1")).toEqual(["Jane Roe", "J. Roe"]);
    expect(after.given.find((record) => record.standIn === "PERSON_2")?.text).toBe("J. Roe");
  });

  test("links several at once, in the order they were given", () => {
    const after = linked(table, "PERSON_4", ["PERSON_3", "PERSON_1"]);
    expect(texts(after, "PERSON_4")).toEqual(["Bob", "Jane Roe", "Ms Roe"]);
  });

  test("moves the spellings already linked into one of the others to the survivor, never chaining", () => {
    const first = linked(table, "PERSON_2", ["PERSON_3"]);
    const after = linked(first, "PERSON_1", ["PERSON_2"]);
    expect(texts(after, "PERSON_1")).toEqual(["Jane Roe", "J. Roe", "Ms Roe"]);
    expect(writtenWith(after, ms)).toBe("PERSON_1");
    expect(unchained(after)).toBe(true);
  });

  test("adds to a survivor that already has spellings", () => {
    const first = linked(table, "PERSON_1", ["PERSON_2"]);
    const after = linked(first, "PERSON_1", ["PERSON_3"]);
    expect(texts(after, "PERSON_1")).toEqual(["Jane Roe", "J. Roe", "Ms Roe"]);
    expect(unchained(after)).toBe(true);
  });

  test("links a value that is not in use too, so it keeps its link when it is marked again", () => {
    // The table knows nothing of marks: every record written with the others is linked.
    const after = linked(table, "PERSON_1", ["PERSON_2"]);
    expect(give(after, [short])).toBe(after);
    expect(writtenWith(give(after, [short]), short)).toBe("PERSON_1");
  });

  test("refuses stand-ins of two types", () => {
    expect(link(table, standIn("PERSON_1"), [standIn("EMAIL_1")])).toBe("stand-in-types-differ");
  });

  test("refuses a stand-in never given, one whose own value is linked away, and the survivor among the others", () => {
    const first = linked(table, "PERSON_1", ["PERSON_2"]);
    expect(link(table, standIn("PERSON_9"), [standIn("PERSON_1")])).toBe("stand-in-not-linkable");
    expect(link(table, standIn("PERSON_1"), [standIn("PERSON_9")])).toBe("stand-in-not-linkable");
    expect(link(first, standIn("PERSON_2"), [standIn("PERSON_3")])).toBe("stand-in-not-linkable");
    expect(link(first, standIn("PERSON_3"), [standIn("PERSON_2")])).toBe("stand-in-not-linkable");
    expect(link(table, standIn("PERSON_1"), [standIn("PERSON_1")])).toBe("stand-in-not-linkable");
  });

  test("changes nothing with no others", () => {
    expect(link(table, standIn("PERSON_1"), [])).toBe(table);
  });

  test("splits off one spelling of three: it is written with its own stand-in again, and the rest stay", () => {
    const three = linked(table, "PERSON_1", ["PERSON_2", "PERSON_3"]);
    const after = split(three, short);
    if (typeof after === "string") throw new Error(after);
    expect(after.given).toBe(table.given);
    expect(writtenWith(after, short)).toBe("PERSON_2");
    expect(texts(after, "PERSON_1")).toEqual(["Jane Roe", "Ms Roe"]);
    expect(texts(after, "PERSON_2")).toEqual(["J. Roe"]);
  });

  test("refuses to split off a value with no link, such as a stand-in's own", () => {
    const after = linked(table, "PERSON_1", ["PERSON_2"]);
    expect(split(after, jane)).toBe("spelling-not-linked");
    expect(split(after, bob)).toBe("spelling-not-linked");
  });

  test("never frees a number: a new value after a link and a split gets the next one", () => {
    const after = split(linked(table, "PERSON_1", ["PERSON_2"]), short);
    if (typeof after === "string") throw new Error(after);
    expect(give(after, [{ type: "person", key: "new", text: "New" }]).given.at(-1)?.standIn).toBe("PERSON_5");
    expect(give(linked(table, "PERSON_1", ["PERSON_2"]), [{ type: "person", key: "new", text: "New" }]).given.at(-1)?.standIn).toBe("PERSON_5");
  });
});
