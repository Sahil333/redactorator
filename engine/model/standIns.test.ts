import { describe, expect, test } from "vitest";
import schema from "../../dataset/ground-truth.schema.json";
import { customMarkType } from "./markTypes";
import { builtInCodes, emptyTable, give, isStandIn, nextNumber, parseStandIn, spellings, typeCode, writtenWith, type StandIn, type StandInTable } from "./standIns";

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
    expect(types).toHaveLength(73);
    expect(types.filter((type) => !builtInCodes.has(type))).toEqual(["other"]);
    expect([...builtInCodes.keys()].filter((type) => !types.includes(type))).toEqual([]);
  });

  test("gives no two types one code, and each code has the form", () => {
    const codes = [...builtInCodes.values()];
    expect(new Set(codes).size).toBe(72);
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
    expect(spellings(table, standIn("PERSON_1"))).toEqual(["Jane Roe", "J. Roe"]);
    expect(spellings(table, standIn("PERSON_3"))).toEqual(["Bob"]);
    expect(spellings(table, standIn("PERSON_9"))).toEqual([]);
  });
});
