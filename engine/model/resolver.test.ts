import { describe, expect, test } from "vitest";
import type { Evidence, FindingChange, Hit } from "./findings";
import { isPageIndex, pointBox, type PageIndex } from "./geometry";
import type { Mark } from "./marks";
import { resolve, type ResolverInput } from "./resolver";

function pageAt(index: number): PageIndex {
  if (!isPageIndex(index)) throw new Error("A bad page");
  return index;
}
const first = pageAt(0);
const second = pageAt(1);
const box = pointBox(0, 0, 1, 1);

const checksum: Evidence = { kind: "checksum", level: "checked" };
const label: Evidence = { kind: "label", level: "labelled", label: "UAN" };
const format: Evidence = { kind: "format", level: "format" };

const hit = (text: string, start: number, more: Partial<Hit> = {}): Hit => ({
  page: first,
  start,
  end: start + text.length,
  text,
  identifier: "us-ssn",
  evidence: [format],
  rule: "us-ssn",
  recognizer: "pattern",
  ...more,
});

function textMark(id: number, text: string, start: number, page: PageIndex = first): Mark {
  if (box === undefined) throw new Error("A bad box");
  return { id, type: "other", linkId: "", isNew: false, target: { kind: "text", text, pieces: [{ page, start, end: start + text.length, boxes: [box], text }] } };
}

const resolved = (input: Partial<ResolverInput>) => resolve({ hits: [], marks: [], rejected: [], changes: new Map(), pages: new Map(), ...input });

describe("resolve", () => {
  test("a hit where a mark of the same value sits is left out; one inside or around a mark of another value is kept", () => {
    const hits = [hit("123-45-6789", 0), hit("987-65-4321", 20), hit("555-12-3456", 40)];
    const marks = [
      // The same value, written another way.
      textMark(1, "123 45 6789", 0),
      // Inside the second hit.
      textMark(2, "65-4321", 24),
      // Around the third hit.
      textMark(3, "SSN 555-12-3456", 36),
    ];
    expect(resolved({ hits, marks }).map(({ text }) => text)).toEqual(["987-65-4321", "555-12-3456"]);
  });

  test("a mark of the same value over only part of a hit leaves it in, unless what lies outside the mark is no letter or digit", () => {
    const hits = [hit("77 77", 0), hit("(Jane Roe),", 10, { identifier: "person" })];
    const pages = new Map([[first, [..."77 77 77".padEnd(10), ..."(Jane Roe),"]]]);
    expect(resolved({ hits, pages, marks: [textMark(1, "77 77", 3), textMark(2, "Jane Roe", 11)] }).map(({ text }) => text)).toEqual(["77 77"]);
  });

  test("a place widened past a mark of its value or its type stays; one whose move does not fit, and one whose mark holds the wider span, are left out", () => {
    const hits = [hit("Roe", 5), hit("Roe", 20), hit("Roe", 35)].map((each) => ({ ...each, identifier: "person" }));
    const pages = new Map([[first, [..."Jane Roe".padEnd(20), ..."Roe".padEnd(10), ..."Jane Roe"]]]);
    const changes = new Map<string, FindingChange>([["roe", { moves: [{ edge: "start", adds: "jane " }] }]]);
    const kept = [{ key: "roe", places: [{ page: first, start: 5, end: 8 }], spans: [{ page: first, start: 0, end: 8 }] }];
    const around = textMark(3, "Jane Roe", 30);
    const marksOf = (type: string, text: string) => [{ ...textMark(1, text, 5), type }, { ...textMark(2, "Roe", 20), type }, { ...around, type }];
    // Of its value, then of its type and another value: "Roe J" holds only the place as found.
    expect(resolved({ hits, pages, changes, marks: marksOf("other", "Roe") })).toMatchObject(kept);
    expect(resolved({ hits, pages, changes, marks: marksOf("person", "Roe J") })).toMatchObject(kept);
    // Without the move, every place is hidden.
    expect(resolved({ hits, pages, marks: marksOf("person", "Roe") })).toEqual([]);
  });

  test("a mark of the same value on another page, or beside the hit, leaves it in", () => {
    const hits = [hit("123-45-6789", 0)];
    expect(resolved({ hits, marks: [textMark(1, "123-45-6789", 0, second), textMark(2, "123-45-6789", 11)] })).toHaveLength(1);
  });

  test("a hit of a rejected value is offered, its row unticked; a change of the user's ticks it", () => {
    const hits = [hit("123-45-6789", 0), hit("987-65-4321", 20)];
    expect(resolved({ hits, rejected: ["123456789"] }).map(({ key, ticked }) => [key, ticked])).toEqual([
      ["123456789", false],
      ["987654321", true],
    ]);
    expect(resolved({ hits, rejected: ["123456789"], changes: new Map([["123456789", { ticked: true }]]) }).map(({ ticked }) => ticked)).toEqual([true, true]);
  });

  test("hits on one span are one finding with a candidate per identifier, the stronger evidence the default", () => {
    const hits = [hit("123456789012", 0, { identifier: "in-uan", evidence: [label] }), hit("123456789012", 0, { identifier: "in-aadhaar", evidence: [checksum] })];
    const [finding, ...rest] = resolved({ hits });
    expect(rest).toEqual([]);
    expect(finding?.candidates.map(({ identifier }) => identifier)).toEqual(["in-aadhaar", "in-uan"]);
    expect(finding).toMatchObject({ type: "in-aadhaar", reasons: [checksum], ticked: true });
  });

  test("the nearest naming label picks the default before stronger evidence, its nearest place counting for a value at two places", () => {
    // A label with no distance does not name the value: at the second place the SSN label reaches past a value of its own.
    const ssn = (distance?: number): Evidence => ({ kind: "label", level: "labelled", label: "SSN", ...(distance !== undefined && { distance }) });
    const ein: Evidence[] = [{ kind: "list", level: "checked", list: "EIN prefix" }, { kind: "label", level: "labelled", label: "EIN", distance: 5 }];
    const hits = [
      hit("271048563", 0, { evidence: [ssn(2)] }),
      hit("271048563", 0, { identifier: "us-ein", rule: "us-ein", evidence: ein }),
      hit("271048563", 0, { page: second, evidence: [ssn()] }),
      hit("271048563", 0, { page: second, identifier: "us-ein", rule: "us-ein", evidence: ein }),
    ];
    expect(resolved({ hits }).map(({ candidates }) => candidates.map(({ identifier }) => identifier))).toEqual([["us-ssn", "us-ein"]]);
  });

  test("on an equal distance the longer naming label picks the default", () => {
    const hits = [
      hit("271048563", 0, { evidence: [{ kind: "label", level: "labelled", label: "Tax ID", distance: 2 }] }),
      hit("271048563", 0, { identifier: "us-ein", rule: "us-ein", evidence: [{ kind: "label", level: "labelled", label: "Federal Tax ID", distance: 2 }] }),
    ];
    expect(resolved({ hits }).map(({ candidates }) => candidates.map(({ identifier }) => identifier))).toEqual([["us-ein", "us-ssn"]]);
  });

  test("with equal evidence, the order of the packs, then of the rules, picks the default", () => {
    const card = hit("4111111111111111", 0, { identifier: "us-bank-account" });
    const other = { ...card, identifier: "payment-card" };
    const firstRule = { ...card, identifier: "in-bank-account" };
    const secondRule = { ...card, identifier: "in-aadhaar" };
    expect(resolved({ hits: [card, other] })[0]?.candidates.map(({ identifier }) => identifier)).toEqual(["payment-card", "us-bank-account"]);
    expect(resolved({ hits: [firstRule, secondRule] })[0]?.candidates.map(({ identifier }) => identifier)).toEqual(["in-bank-account", "in-aadhaar"]);
  });

  test("two hits whose spans overlap are two findings", () => {
    const hits = [hit("12-34-56 12345678", 0, { identifier: "uk-sort-code-account" }), hit("12345678", 9, { identifier: "us-bank-account" })];
    expect(resolved({ hits }).map(({ text, places }) => [text, places])).toEqual([
      ["12-34-56 12345678", [{ page: first, start: 0, end: 17 }]],
      ["12345678", [{ page: first, start: 9, end: 17 }]],
    ]);
  });

  test("places that share a key are one finding, written as at its first place, with every identifier found at any of them", () => {
    const hits = [hit("123 45 6789", 0, { page: second }), hit("123-45-6789", 30, { identifier: "us-itin", evidence: [checksum] }), hit("123-45-6789", 50)];
    const [finding, ...rest] = resolved({ hits });
    expect(rest).toEqual([]);
    expect(finding).toMatchObject({
      key: "123456789",
      text: "123-45-6789",
      places: [
        { page: first, start: 30, end: 41 },
        { page: first, start: 50, end: 61 },
        { page: second, start: 0, end: 11 },
      ],
      type: "us-itin",
    });
    expect(finding?.candidates.map(({ identifier }) => identifier)).toEqual(["us-itin", "us-ssn"]);
  });

  test("sorts the strongest evidence first, then by first place", () => {
    const hits = [hit("111-11-1111", 0), hit("222-22-2222", 20, { evidence: [label] }), hit("333-33-3333", 40, { evidence: [checksum] }), hit("444-44-4444", 0, { page: second, evidence: [label] })];
    expect(resolved({ hits }).map(({ text }) => text)).toEqual(["333-33-3333", "222-22-2222", "444-44-4444", "111-11-1111"]);
  });

  test("applies the user's changes by key, and ignores a change whose finding is gone", () => {
    const hits = [hit("123456789012", 0, { identifier: "in-uan", evidence: [label] }), hit("123456789012", 0, { identifier: "in-aadhaar", evidence: [checksum] })];
    const changes = new Map<string, FindingChange>([
      ["123456789012", { ticked: false, type: "in-uan" }],
      ["gone", { ticked: false }],
    ]);
    expect(resolved({ hits, changes })).toMatchObject([{ ticked: false, type: "in-uan", reasons: [label] }]);
    // A type that is no candidate has no evidence.
    expect(resolved({ hits, changes: new Map([["123456789012", { type: "other" }]]) })).toMatchObject([{ type: "other", reasons: [] }]);
  });

  test("rows whose spans come to read alike stay apart, and a place where its span's value is marked is left out", () => {
    const hits = [hit("123-45-6789", 0), hit("123-45", 20), hit("123-45-6789", 40)];
    const pages = new Map([[first, [..."123-45-6789".padEnd(20), ..."123-45".padEnd(20), ..."123-45-6789"]]]);
    // The joiner between the digits is gone from the normalised text.
    const changes = new Map<string, FindingChange>([["123456789", { moves: [{ edge: "end", removes: "6789" }] }]]);
    expect(resolved({ hits, changes, pages, marks: [textMark(1, "123-45", 40)] })).toMatchObject([
      { key: "123456789", text: "123-45-6789", places: [{ page: first, start: 0, end: 11 }], spans: [{ page: first, start: 0, end: 6 }] },
      { key: "12345", text: "123-45", places: [{ page: first, start: 20, end: 26 }] },
    ]);
  });

  test("a type change, a tick or a move moves no row", () => {
    const hits = [hit("111-11-1111", 0, { evidence: [checksum] }), hit("222-22-2222", 20, { evidence: [label] })];
    const changes = new Map<string, FindingChange>([["111111111", { ticked: false, type: "other" }]]);
    expect(resolved({ hits, changes }).map(({ text }) => text)).toEqual(["111-11-1111", "222-22-2222"]);
  });

  describe("with the pattern stage's values owned", () => {
    const owned = { keys: ["123456789"], places: [{ page: first, start: 10, end: 21 }] };
    const placed = { keys: [], places: owned.places };

    test("a value both stages find is left out at every place, written any way; another value stays", () => {
      const hits = [hit("123-45-6789", 10), hit("123 45 6789", 40, { page: second }), hit("987-65-4321", 30)];
      expect(resolved({ hits, owned }).map(({ text }) => text)).toEqual(["987-65-4321"]);
    });

    test("a hit at the same place as a pattern hit is left out", () => {
      expect(resolved({ hits: [hit("123-45-6789", 10, { identifier: "us-itin" })], owned: placed })).toEqual([]);
    });

    test("a hit inside a pattern hit is left out, either end of it included", () => {
      const hits = [hit("123-45", 10), hit("45-6789", 14), hit("45-67", 14)];
      expect(resolved({ hits, owned: placed })).toEqual([]);
    });

    test("a hit that overlaps a pattern hit or holds it, or is at its place on another page, stays", () => {
      const hits = [hit("SSN 123", 6), hit("6789 and 1", 17), hit("SSN 123-45-6789.", 6, { identifier: "us-itin" }), hit("123-45-6789", 10, { page: second })];
      expect(resolved({ hits, owned: placed }).map(({ text }) => text)).toEqual(["SSN 123", "SSN 123-45-6789.", "6789 and 1", "123-45-6789"]);
    });

    test("with no owned, nothing is left out", () => {
      const hits = [hit("123-45-6789", 10), hit("123 45 6789", 40, { page: second }), hit("45-67", 14, { identifier: "us-itin" })];
      expect(resolved({ hits }).map(({ key }) => key)).toEqual(["123456789", "4567"]);
      expect(resolved({ hits, owned })).toEqual([]);
    });
  });

  test("the same input gives the same output", () => {
    const hits = [hit("123-45-6789", 0), hit("987-65-4321", 20, { evidence: [checksum] })];
    expect(resolved({ hits })).toEqual(resolved({ hits }));
  });

  test("resolves 5,000 hits against 5,000 marks within 200 ms", () => {
    const values = Array.from({ length: 5000 }, (_, at) => String(100_000_000 + at * 7));
    const hits = values.map((value, at) => hit(value, (at % 50) * 20, { page: pageAt(Math.floor(at / 50)), evidence: [at % 3 === 0 ? checksum : format] }));
    // Every other value is marked where it was found; the rest are marked elsewhere.
    const marks = values.map((value, at) => textMark(at + 1, value, at % 2 === 0 ? (at % 50) * 20 : 1000 + at, pageAt(Math.floor(at / 50))));
    const started = Date.now();
    const findings = resolved({ hits, marks });
    const took = Date.now() - started;
    expect(findings).toHaveLength(2500);
    expect(took).toBeLessThan(200);
  });
});
