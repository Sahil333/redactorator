import { describe, expect, test } from "vitest";
import type { PageChar, PageText } from "./document";
import { agreed, everyPlace, type FindingChange, type FindingPlace, type Hit } from "./findings";
import { isPageIndex, pointBox, type PageIndex } from "./geometry";
import { itemKey, type Mark } from "./marks";
import { findAll, placesFinder } from "./match";
import { rangeText, searchChars } from "./pageText";
import { newDocumentId, type HiddenValue, type Project, type ProjectDocument } from "./project";
import { resolve } from "./resolver";
import { askedHere, settle, type SettleInput, type StageFindings } from "./settle";
import { pageChars } from "./edges";
import { approve } from "./spread";
import { textTarget } from "./selection";

function pageAt(index: number): PageIndex {
  if (!isPageIndex(index)) throw new Error("A bad page");
  return index;
}

/** One line of 6 pt letters. */
const line = (text: string): PageText => ({
  chars: [...text].map((c, at): PageChar => {
    const box = pointBox(72 + at * 6, 80, 78 + at * 6, 96);
    if (box === undefined) throw new Error("A bad box");
    return { c, box };
  }),
});

/** The `nth` place where `text` stands in `texts`, by its letters as written. */
function placeOf(texts: readonly PageText[], text: string, nth = 0): FindingPlace {
  const all = texts.flatMap(({ chars }, page) => {
    const whole = chars.map(({ c }) => c).join("");
    return [...whole.matchAll(new RegExp(text, "g"))].map(({ index }) => ({ page: pageAt(page), start: index, end: index + text.length }));
  });
  const place = all[nth];
  if (place === undefined) throw new Error(`No place ${nth} of ${text}`);
  return place;
}

const hitOf = (texts: readonly PageText[], text: string, nth = 0): Hit => ({
  ...placeOf(texts, text, nth),
  text,
  identifier: "person",
  evidence: [{ kind: "model", level: "labelled" }],
  rule: "person",
  recognizer: "model",
});

function markOf(texts: readonly PageText[], id: number, text: string, nth = 0, more: Partial<Mark> = {}): Mark {
  const target = textTarget(new Map(texts.map((page, index) => [pageAt(index), page])), [placeOf(texts, text, nth)]);
  if (typeof target === "string") throw new Error(target);
  return { id, type: "person", linkId: "", isNew: false, target, ...more };
}

const stage = (hits: readonly Hit[], changes: Readonly<Record<string, FindingChange>> = {}): StageFindings => ({ stage: "model", hits, changes: new Map(Object.entries(changes)) });

const settled = (texts: readonly PageText[], stages: readonly StageFindings[], more: Partial<SettleInput> = {}) =>
  settle({ texts, stages, marks: [], visible: [], shown: [], rejected: [], lost: new Set(), asked: new Set(), ...more });

/** Each place as "page:start text". */
const said = (marks: readonly Mark[]) => marks.map(({ target }) => (target.kind === "text" ? `${target.pieces[0].page}:${target.pieces[0].start} ${target.text}` : "box"));

const saidOf = (texts: readonly PageText[], text: string, ...nths: readonly number[]) => nths.map((nth) => said([markOf(texts, 0, text, nth)])[0]);

/** What the text reads as once a document with `marks` and `visible` is approved: each hidden letter as "█". */
function approvedText(texts: readonly PageText[], marks: readonly Mark[], visible: readonly Mark[], lost: ReadonlySet<number> = new Set()): string[] {
  const id = newDocumentId();
  const document: ProjectDocument = { id, file: "a.pdf", sha256: "00", pages: texts.length, marks, visible, shown: [], removedSeen: [], rejected: [], versions: [] };
  const project: Project = { id: "p", name: "Letters", created: "2026-12-26T00:00:00.000Z", archived: false, hidden: [], documents: [document] };
  const keys = [...new Set(marks.map(itemKey))];
  const places = findAll(texts.map(searchChars), keys).map(({ key, page, start, end }) => ({ document: id, key: keys[key] ?? "", page: pageAt(page), start, end }));
  const [first, ...rest] = texts;
  if (first === undefined) throw new Error("No page");
  const after = approve(project, id, new Map([[id, { texts: [first, ...rest], images: [] }]]), places, [], lost)?.project.documents[0];
  const pieces = (after?.marks ?? []).flatMap(({ target }) => (target.kind === "text" ? target.pieces : []));
  return texts.map((text, page) => text.chars.map(({ c }, at) => (pieces.some((piece) => piece.page === page && piece.start <= at && at < piece.end) ? "█" : c)).join(""));
}

const will = [line("Will will pay. He will sign."), line("Ask Will. It will do.")];
const willHits = [hitOf(will, "Will", 0), hitOf(will, "Will", 1)];
const everyWill = ["will", "will", "will"].map((text, nth) => placeOf(will, text, nth));

describe("settle", () => {
  test("every place of a value is hidden, found or not, with ids after the highest of both lists", () => {
    const { marks, visible, accepted } = settled(will, [stage(willHits)], { visible: [markOf(will, 7, "sign")] });
    expect(said(marks)).toEqual([...saidOf(will, "Will", 0, 1), ...saidOf(will, "will", 0, 1, 2)]);
    expect(marks.map(({ id }) => id)).toEqual([8, 9, 10, 11, 12]);
    expect([visible, accepted]).toEqual([[], ["will"]]);
  });

  test("CUJ 3: with more places unticked, an approval hides the found places alone", () => {
    const { marks, visible } = settled(will, [stage(willHits, { will: { ticked: true, unticked: everyWill } })]);
    expect(said(visible)).toEqual(saidOf(will, "will", 0, 1, 2));
    expect(approvedText(will, marks, visible)).toEqual(["████ will pay. He will sign.", "Ask ████. It will do."]);
  });

  test("a place that joins once more places were unticked joins unticked, and joins ticked where one place alone was", () => {
    const longer = [...will, line("Then will too.")];
    const off = settled(will, [stage(willHits, { will: { ticked: true, unticked: everyWill } })]);
    expect(approvedText(longer, off.marks, off.visible)[2]).toBe("Then will too.");
    const one = settled(will, [stage(willHits, { will: { ticked: true, unticked: everyWill.slice(0, 1) } })]);
    expect(approvedText(longer, one.marks, one.visible)[2]).toBe("Then ████ too.");
  });

  test("a later run starts a value unticked once it was left visible whole, or its more places were", () => {
    const longer = [...will, line("Then will too.")];
    const again = (marks: readonly Mark[], visible: readonly Mark[]) => settled(longer, [stage([hitOf(longer, "will", 3)])], { marks, visible });
    const whole = settled(will, [stage(willHits, { will: { ticked: false, unticked: [] } })]);
    expect(said(again(whole.marks, whole.visible).visible)).toEqual(saidOf(longer, "will", 3));
    const off = settled(will, [stage(willHits, { will: { ticked: true, unticked: everyWill } })]);
    expect(said(again(off.marks, off.visible).visible)).toEqual(saidOf(longer, "will", 3));
  });

  test("an unticked value with moved edges settles as found, so the next run does not offer it", () => {
    const texts = [line("Hasan Rizvi met Hasan Rizvi.")];
    const hits = [hitOf(texts, "Rizvi", 0), hitOf(texts, "Rizvi", 1)];
    const { marks, visible } = settled(texts, [stage(hits, { rizvi: { moves: [{ edge: "start", adds: "hasan " }], ticked: false } })]);
    expect([marks, said(visible)]).toEqual([[], saidOf(texts, "Rizvi", 0, 1)]);
    expect(settled(texts, [stage(hits)], { visible })).toMatchObject({ marks: [], visible: [] });
  });

  test("one place unticked in a row with moved edges is left out by the approval that hides the others", () => {
    const texts = [line("Hasan Rizvi met Hasan Rizvi.")];
    const hits = [hitOf(texts, "Rizvi", 0), hitOf(texts, "Rizvi", 1)];
    const { marks, visible } = settled(texts, [stage(hits, { rizvi: { moves: [{ edge: "start", adds: "hasan " }], unticked: [placeOf(texts, "Rizvi", 1)] } })]);
    expect(approvedText(texts, marks, visible)).toEqual(["███████████ met Hasan Rizvi."]);
    expect(settled(texts, [stage(hits)], { marks, visible })).toMatchObject({ marks: [], visible: [] });
  });

  test("a value shortened by a moved edge is hidden where the shorter text stands", () => {
    const texts = [line("John Smith Invoice"), line("Pay John Smith")];
    const { marks } = settled(texts, [stage([hitOf(texts, "John Smith Invoice")], { "john smith invoice": { moves: [{ edge: "end", removes: " invoice" }] } })]);
    expect(approvedText(texts, marks, [])).toEqual(["██████████ Invoice", "Pay ██████████"]);
  });

  test("an unticked merge settles as its parts, and a part's other places keep their own ticks", () => {
    const texts = [line("Shams Hasan Rizvi signed."), line("Ask Shams.")];
    const hits = [hitOf(texts, "Shams", 0), hitOf(texts, "Hasan Rizvi")];
    const joins = [["shams", "hasan rizvi"]] as const;
    const off = settled(texts, [stage(hits, { "shams hasan rizvi": { joins, ticked: false } })]);
    expect(said(off.visible)).toEqual([...saidOf(texts, "Shams", 0), ...saidOf(texts, "Hasan Rizvi", 0)]);
    expect(approvedText(texts, off.marks, off.visible)).toEqual(["Shams Hasan Rizvi signed.", "Ask █████."]);
    const on = settled(texts, [stage(hits, { "shams hasan rizvi": { joins, ticked: true } })]);
    expect(approvedText(texts, on.marks, on.visible)).toEqual(["█████████████████ signed.", "Ask █████."]);
  });

  test("a hand mark over the found place leaves the value's other places to be hidden", () => {
    const texts = [line("Dana Whitlock signed."), line("Ask Whitlock.")];
    const { marks, visible } = settled(texts, [stage([hitOf(texts, "Whitlock", 0)])], { marks: [markOf(texts, 1, "Dana Whitlock")] });
    // The place inside the hand mark joins too: with that mark unticked later, it is listed as hidden.
    expect([said(marks), visible]).toEqual([saidOf(texts, "Whitlock", 1, 0), []]);
    expect(approvedText(texts, marks, [markOf(texts, 1, "Dana Whitlock")])).toEqual(["Dana ████████ signed.", "Ask ████████."]);
  });

  test("after findings settle an approval of the same text adds nothing, also for a place no row held", () => {
    const texts = [line("Will Harper and Will met Hasan Rizvi Will.")];
    const hits = [hitOf(texts, "Will", 1)];
    const inside = [markOf(texts, 1, "Will Harper"), markOf(texts, 2, "Hasan Rizvi Will")];
    for (const unticked of [[], [placeOf(texts, "Will", 0), placeOf(texts, "Will", 2)]]) {
      const { marks, visible } = settled(texts, [stage(hits, { will: { ticked: true, unticked } })], { marks: inside });
      expect(marks.length + visible.length).toBe(3);
    }
  });

  test("a value inside a merge that took in no finding of it is listed, and hidden by its own tick", () => {
    const texts = [line("Shams Hasan Rizvi signed."), line("Ask Rizvi.")];
    const hits = [hitOf(texts, "Shams"), hitOf(texts, "Hasan Rizvi"), hitOf(texts, "Rizvi", 1)];
    const { marks, visible } = settled(texts, [stage(hits, { "shams hasan rizvi": { joins: [["shams", "hasan rizvi"]], ticked: false } })]);
    expect(said(marks)).toEqual(saidOf(texts, "Rizvi", 1, 0));
    expect(approvedText(texts, marks, visible)).toEqual(["Shams Hasan █████ signed.", "Ask █████."]);
  });

  test("an unticked value that waits at the gate leaves it asking; one hidden here at another place is left visible", () => {
    const asked = new Set(["will"]);
    const off = { will: { ticked: false } };
    expect(settled(will, [stage(willHits, off)], { asked })).toMatchObject({ marks: [], visible: [], rejected: ["will"], accepted: [] });
    // An approval would hide the unticked places of a value it hides, so they have to be left visible.
    const some = settled(will, [stage(willHits, { will: { ticked: true, unticked: everyWill } })], { asked });
    expect([some.rejected, approvedText(will, some.marks, some.visible)]).toEqual([[], ["████ will pay. He will sign.", "Ask ████. It will do."]]);
    const hand = settled(will, [stage(willHits.slice(1), off)], { asked, marks: [markOf(will, 1, "Will", 0)] });
    expect([hand.rejected, approvedText(will, [markOf(will, 1, "Will", 0)], hand.visible)]).toEqual([[], ["████ will pay. He will sign.", "Ask Will. It will do."]]);
  });

  test("a value kept visible at the gate starts unticked, and is left visible; a row whose moved edges make it another value, or that value, still does", () => {
    const texts = [line("Dana Whitlock signed."), line("Ask Whitlock.")];
    const shown = ["dana whitlock"];
    const nothing = settled(texts, [stage([hitOf(texts, "Dana Whitlock")])], { shown });
    expect([nothing.marks, said(nothing.visible), nothing.rejected]).toEqual([[], saidOf(texts, "Dana Whitlock", 0), []]);
    const narrowed = settled(texts, [stage([hitOf(texts, "Dana Whitlock")], { "dana whitlock": { ticked: true, moves: [{ edge: "start", removes: "dana " }] } })], { shown });
    expect(said(narrowed.marks)).toEqual(saidOf(texts, "Whitlock", 0, 1));
    const widened = settled(texts, [stage([hitOf(texts, "Whitlock", 0)], { whitlock: { moves: [{ edge: "start", adds: "dana " }] } })], { shown });
    // Where the wider text does not stand, the value as found stays hidden.
    expect(said(widened.marks)).toEqual([...saidOf(texts, "Dana Whitlock", 0), ...saidOf(texts, "Whitlock", 1, 0)]);
  });

  test("a lost mark holds nothing: the found place is marked, and takes its place", () => {
    const lost = markOf(will, 3, "Will", 0);
    const { marks, replaces } = settled(will, [stage(willHits)], { marks: [lost], lost: new Set([3]) });
    expect([said(marks), replaces]).toEqual([[...saidOf(will, "Will", 0, 1), ...saidOf(will, "will", 0, 1, 2)], [3]]);
  });

  test("a value the user left visible stays so, and joins no list twice", () => {
    const visible = [markOf(will, 1, "will", 0)];
    const after = settled(will, [stage(willHits, { will: { ticked: true } })], { visible });
    expect([said(after.marks), after.visible]).toEqual([[...saidOf(will, "Will", 0, 1), ...saidOf(will, "will", 1, 2)], []]);
    expect(approvedText(will, after.marks, visible)).toEqual(["████ will pay. He ████ sign.", "Ask ████. It ████ do."]);
  });

  test("a place a hand mark holds as found joins no other list, though its moved edges reach past the mark", () => {
    const texts = [line("Hasan Rizvi signed.")];
    const after = settled(texts, [stage([hitOf(texts, "Rizvi")], { rizvi: { moves: [{ edge: "start", adds: "hasan " }], ticked: false } })], { marks: [markOf(texts, 1, "Rizvi")] });
    expect([after.marks, after.visible]).toEqual([[], []]);
  });

  test("of two rows that read as one value at one place, the unticked one counts, and the place is left visible", () => {
    const texts = [line("Dana Whitlock signed.")];
    const hits = [hitOf(texts, "Dana Whitlock"), hitOf(texts, "Whitlock")];
    const after = settled(texts, [stage(hits, { "dana whitlock": { moves: [{ edge: "start", removes: "dana " }], ticked: false } })]);
    expect([after.marks, said(after.visible).toSorted()]).toEqual([[], ["0:0 Dana Whitlock", "0:5 Whitlock"]]);
    // Hidden in another document, it still waits at the gate.
    const asked = settled(texts, [stage(hits, { "dana whitlock": { moves: [{ edge: "start", removes: "dana " }], ticked: false } })], { asked: new Set(["whitlock"]) });
    expect([said(asked.visible), asked.rejected]).toEqual([saidOf(texts, "Dana Whitlock", 0), ["whitlock"]]);
    // Once the unticked row is gone, its place left visible, the ticked row counts.
    const alone = settled(texts, [stage(hits, { "dana whitlock": { moves: [{ edge: "start", removes: "dana " }], ticked: false } })], { visible: [markOf(texts, 1, "Dana Whitlock")] });
    expect([said(alone.marks), alone.visible]).toEqual([saidOf(texts, "Whitlock", 0), []]);
  });

  test("a place removed from the review settles nothing; it is another row's once a moved edge makes that row read as its value", () => {
    const texts = [line("Ask Whitlock."), line("Dana Whitlock signed.")];
    const hits = [hitOf(texts, "Whitlock", 0), hitOf(texts, "Dana Whitlock")];
    const removed = [{ ...placeOf(texts, "Whitlock", 0), key: "whitlock" }, { ...placeOf(texts, "Whitlock", 1), key: "whitlock" }];
    const gone = settled(texts, [stage(hits, { whitlock: { removed } })]);
    expect([said(gone.marks), gone.visible]).toEqual([saidOf(texts, "Dana Whitlock", 0), []]);
    const changes = new Map<string, FindingChange>([["whitlock", { removed }], ["dana whitlock", { moves: [{ edge: "start", removes: "dana " }] }]]);
    const rows = resolve({ hits, changes, marks: [], rejected: [], pages: pageChars(texts), others: placesFinder(texts, searchChars) });
    expect(rows.map((finding) => [finding.text, everyPlace(finding).map(({ span }) => span.page)])).toEqual([["Dana Whitlock", [1, 0]]]);
  });

  test("rows that read as one value at one place show one tick there, the one the place settles by", () => {
    const texts = [line("Dana Whitlock signed."), line("Ask Whitlock.")];
    const hits = [hitOf(texts, "Dana Whitlock"), hitOf(texts, "Whitlock", 1)];
    const rows = (whitlock: FindingChange) => {
      const changes = new Map<string, FindingChange>([["dana whitlock", { moves: [{ edge: "start", removes: "dana " }] }], ["whitlock", whitlock]]);
      const found = resolve({ hits, changes, marks: [], rejected: [], pages: pageChars(texts), others: placesFinder(texts, searchChars) });
      return agreed(found).map((finding) => [finding.text, everyPlace(finding).map(({ span, ticked }) => `${span.page} ${ticked}`)]);
    };
    expect(rows({})).toEqual([["Dana Whitlock", ["0 true"]], ["Whitlock", ["1 true"]]]);
    // The model found both on page 1 too, where the shortened row reads as the other.
    hits.push(hitOf(texts, "Whitlock", 0));
    expect(rows({ unticked: [placeOf(texts, "Whitlock", 0)] })).toEqual([["Dana Whitlock", ["0 false"]], ["Whitlock", ["0 false", "1 true"]]]);
  });

  test("a place unticked in the review stays readable under a hand mark of another value, once that mark is unticked", () => {
    const texts = [line("Will Harper came. Will signed.")];
    const harper = markOf(texts, 1, "Will Harper");
    const { marks, visible } = settled(texts, [stage([hitOf(texts, "Will", 1)], { will: { ticked: true, unticked: [placeOf(texts, "Will", 0)] } })], { marks: [harper] });
    expect([said(marks), said(visible)]).toEqual([saidOf(texts, "Will", 1), saidOf(texts, "Will", 0)]);
    expect(approvedText(texts, marks, [...visible, harper])).toEqual(["Will Harper came. ████ signed."]);
  });

  test("unticking a finding leaves a row that reaches only here so", () => {
    const only = markOf(will, 1, "Will", 0, { reach: "here" });
    const { marks, visible } = settled(will, [stage(willHits.slice(1), { will: { ticked: false } })], { marks: [only] });
    expect([marks, visible.length, visible.every(({ reach }) => reach === "here")]).toEqual([[], 4, true]);
    expect(approvedText([...will, line("Then will too.")], [only], visible)[2]).toBe("Then will too.");
  });

  test("a row whose Spread is off settles its ticks as they are, reaching only here, also where its value waits at the gate", () => {
    const { marks, visible, rejected } = settled(will, [stage(willHits, { will: { reach: "here", unticked: everyWill } })], { asked: new Set(["will"]) });
    expect(said(marks)).toEqual(saidOf(will, "Will", 0, 1));
    expect(said(visible)).toEqual(saidOf(will, "will", 0, 1, 2));
    expect([...marks, ...visible].every(({ reach }) => reach === "here")).toBe(true);
    expect(rejected).toEqual([]);
    expect(approvedText(will, marks, visible)).toEqual(["████ will pay. He will sign.", "Ask ████. It will do."]);
    // A row of the value that reaches every place makes it reach every place again.
    const spread = settled(will, [stage(willHits, { will: { reach: "here" } })], { marks: [markOf(will, 1, "Will")] });
    expect(spread.marks.some(({ reach }) => reach === "here")).toBe(false);
  });

  test("a stage whose hits no longer read settles nothing, and the other does", () => {
    const wrong = { ...hitOf(will, "Will", 0), text: "Bill" };
    const patterns: StageFindings = { ...stage([hitOf(will, "sign")]), stage: "patterns" };
    const after = settled(will, [patterns, stage([wrong])]);
    expect([after.unreadable, said(after.marks), after.marks[0]?.source]).toEqual([["model"], saidOf(will, "sign", 0), "pattern"]);
  });

  test("the gate asks about the values another document hides, and not about those kept visible before", () => {
    const [here, other] = [newDocumentId(), newDocumentId()];
    const value = (key: string, hiddenBy: HiddenValue["hiddenBy"]): HiddenValue => ({ key, text: key, type: "person", hiddenBy });
    const project: Project = { id: "p", name: "", created: "", archived: false, documents: [], hidden: [value("a", [here]), value("b", [here, other]), value("c", []), value("d", [other])] };
    expect([...askedHere(project, { id: here, shown: ["d"] })]).toEqual(["b", "c"]);
  });
});

describe("a row's more places", () => {
  const rows = (texts: readonly PageText[], hits: readonly Hit[], changes: Readonly<Record<string, FindingChange>> = {}, marks: readonly Mark[] = []) =>
    resolve({ hits, marks, rejected: [], changes: new Map(Object.entries(changes)), pages: pageChars(texts), others: placesFinder(texts, searchChars) }).map(({ key, places, moreSpans, moreTicks }) => ({
      key,
      places: places.length,
      more: moreSpans.map(({ page, start, end }, at) => `${moreTicks[at] === true ? "+" : "-"}${page}:${start} ${rangeText(texts[page] ?? line(""), start, end)}`),
    }));

  test("a place unticked as one of the more places stays unticked once the model finds it", () => {
    const changes = { will: { ticked: true, unticked: everyWill } };
    const [before] = resolve({ hits: willHits, marks: [], rejected: [], changes: new Map(Object.entries(changes)), pages: new Map(), others: placesFinder(will, searchChars) });
    const [after] = resolve({ hits: [...willHits, hitOf(will, "will", 2)], marks: [], rejected: [], changes: new Map(Object.entries(changes)), pages: new Map(), others: placesFinder(will, searchChars) });
    expect([before?.ticks, before?.moreTicks]).toEqual([[true, true], [false, false, false]]);
    expect([after?.ticks, after?.moreTicks]).toEqual([[true, true, false], [false, false]]);
  });

  test("the row stays while other places are left, with its found place under a hand mark or in a merge", () => {
    const texts = [line("Shams Hasan Rizvi signed."), line("Ask Shams.")];
    const hits = [hitOf(texts, "Shams", 0), hitOf(texts, "Hasan Rizvi")];
    expect(rows(texts, [hits[0]].flatMap((each) => each ?? []), {}, [markOf(texts, 1, "Shams Hasan Rizvi")])).toEqual([{ key: "shams", places: 0, more: ["+1:4 Shams"] }]);
    expect(rows(texts, hits, { "shams hasan rizvi": { joins: [["shams", "hasan rizvi"]], ticked: true } })).toEqual([
      { key: "shams", places: 0, more: ["+1:4 Shams"] },
      { key: "shams hasan rizvi", places: 1, more: [] },
    ]);
  });

  test("a place one row found is never another row's, when a moved edge makes them one value", () => {
    const texts = [line("Jane Roe saw Jane."), line("Jane left.")];
    const hits = [hitOf(texts, "Jane Roe"), hitOf(texts, "Jane", 1)];
    expect(rows(texts, hits, { "jane roe": { moves: [{ edge: "end", removes: " roe" }] } })).toEqual([
      { key: "jane roe", places: 1, more: ["+1:0 Jane"] },
      { key: "jane", places: 1, more: [] },
    ]);
  });

  const form = [line("SHAJI P. V. 6569 7566"), line("I SHAJI P. V... declare"), line("shaji.n@example.com")];

  test("a longer value of the same type has the places it stands at, not the shorter one inside it; the shorter keeps its others", () => {
    const hits = [hitOf(form, "SHAJI P.", 1), hitOf(form, "SHAJI", 0)];
    expect(rows(form, hits)).toEqual([
      { key: "shaji", places: 0, more: ["+2:0 shaji"] },
      { key: "shaji p", places: 1, more: ["+0:0 SHAJI P"] },
    ]);
    expect(rows(form, hits, { "shaji p": { ticked: false } })).toEqual([
      { key: "shaji", places: 1, more: ["+1:2 SHAJI", "+2:0 shaji"] },
      { key: "shaji p", places: 1, more: ["-0:0 SHAJI P"] },
    ]);
    // Settled, the shorter value is not marked for itself where the longer one hides it.
    expect(said(settled(form.slice(0, 2), [stage(hits)]).marks)).toEqual([...saidOf(form, "SHAJI P.", 1), ...saidOf(form, "SHAJI P", 0)]);
    expect(rows(form, [hitOf(form, "SHAJI P.", 1), { ...hitOf(form, "SHAJI", 0), identifier: "company" }]).map(({ key, more }) => [key, more.length])).toEqual([["shaji", 2], ["shaji p", 1]]);
  });

  test("an edge moved at one place moves at the others it fits, and one dragged too far leaves them hidden as they were", () => {
    const hits = [hitOf(form, "SHAJI P.", 0)];
    const over = (...moves: NonNullable<FindingChange["moves"]>) => rows(form, hits, { "shaji p": { moves } });
    expect(over({ edge: "end", adds: " v" })).toEqual([{ key: "shaji p", places: 1, more: ["+1:2 SHAJI P. V"] }]);
    expect(over({ edge: "end", adds: " v" }, { edge: "end", adds: " 6569" })).toEqual([{ key: "shaji p", places: 1, more: ["+1:2 SHAJI P. V"] }]);
    expect(over({ edge: "end", adds: " v 6569" })).toEqual([{ key: "shaji p", places: 1, more: ["+1:2 SHAJI P"] }]);
  });

  test("a place found with the full stop at its end follows an edge moved at one without it", () => {
    const hits = [hitOf(form, "SHAJI P.", 1)];
    const [row] = resolve({ hits, marks: [], rejected: [], changes: new Map([["shaji p", { moves: [{ edge: "end", adds: ". v" }] }]]), pages: pageChars(form), others: placesFinder(form, searchChars) });
    expect([row?.reads, row?.moreSpans.map(({ key }) => key)]).toEqual([["shaji p. v"], ["shaji p. v"]]);
  });

  describe("no move at one place leaves another readable", () => {
    const adds = (edge: "start" | "end", text: string) => ({ edge, adds: text });
    const removes = (edge: "start" | "end", text: string) => ({ edge, removes: text });
    const approvedWith = (texts: readonly PageText[], hits: readonly Hit[], changes: Readonly<Record<string, FindingChange>>) => {
      const { marks, visible } = settled(texts, [stage(hits, changes)]);
      return approvedText(texts, marks, visible);
    };

    test("a place that reads as a longer value keeps it when another gets there, or is shortened", () => {
      const far = [line("SHAJI P. V. 6569 end"), line("Ask SHAJI P. V. now")];
      const both = (texts: readonly PageText[]) => [hitOf(texts, "SHAJI P", 0), hitOf(texts, "SHAJI P", 1)];
      expect(approvedWith(far, both(far), { "shaji p": { moves: [adds("end", ". v. 6569"), adds("end", ". v")] } })).toEqual(["████████████████ end", "Ask ██████████. now"]);
      const near = [line("SHAJI P. V. end"), line("Ask SHAJI P now")];
      expect(approvedWith(near, both(near), { "shaji p": { moves: [adds("end", ". v"), removes("end", " p")] } })).toEqual(["██████████. end", "Ask █████ P now"]);
    });

    test("two places side by side never come to stand on one", () => {
      const texts = [line("Will Will signs")];
      const [row] = resolve({ hits: [hitOf(texts, "Will", 0), hitOf(texts, "Will", 1)], marks: [], rejected: [], changes: new Map([["will", { moves: [adds("end", " will"), removes("end", " will")] }]]), pages: pageChars(texts), others: placesFinder(texts, searchChars) });
      expect(row?.spans.map(({ start, end }) => [start, end])).toEqual([[0, 4], [5, 9]]);
    });

    test("a place that joined as one edge was shortened stays when the other edge goes too far", () => {
      const texts = [line("Mr John Smith Invoice"), line("Pay John Smith")];
      expect(approvedWith(texts, [hitOf(texts, "John Smith Invoice")], { "john smith invoice": { moves: [removes("end", " invoice"), adds("start", "mr ")] } })).toEqual(["█████████████ Invoice", "Pay ██████████"]);
    });

    const reads = (texts: readonly PageText[], hits: readonly Hit[], key: string, ...moves: NonNullable<FindingChange["moves"]>) =>
      rows(texts, hits, { [key]: { moves } })[0]?.more;

    test("an edge taken too far and then back brings the other places along", () => {
      const texts = [line("SHAJI P. V. 6569 ask"), line("SHAJI P. V. now")];
      const back = [adds("end", ". v. 6569"), removes("end", ". 6569")];
      expect(reads(texts, [hitOf(texts, "SHAJI P", 0)], "shaji p", ...back)).toEqual(["+1:0 SHAJI P. V"]);
      const [row] = resolve({ hits: [hitOf(texts, "SHAJI P", 0), hitOf(texts, "SHAJI P", 1)], marks: [], rejected: [], changes: new Map([["shaji p", { moves: back }]]), pages: pageChars(texts), others: placesFinder(texts, searchChars) });
      expect(row?.reads).toEqual(["shaji p. v", "shaji p. v"]);
    });

    test("a place that joined stays until the value it joined by is back, whatever another place does", () => {
      const smith = [line("Mr John Smith Invoice"), line("Pay John Smith"), line("Ask John Smith Jr")];
      const shortened = [removes("end", " invoice"), adds("start", "mr ")];
      expect(reads(smith, [hitOf(smith, "John Smith Invoice")], "john smith invoice", ...shortened, adds("end", " jr"))).toEqual(["+1:4 John Smith", "+2:4 John Smith Jr"]);
      expect(reads(smith, [hitOf(smith, "John Smith Invoice")], "john smith invoice", removes("end", "e"), removes("end", " invoic"), adds("end", " invoice"))).toEqual([]);
    });

    test("in a run of one word, no two places come to stand on each other", () => {
      const run = [line("Will. Will signs"), line("ask Will. Will now")];
      const [will] = resolve({
        hits: [hitOf(run, "Will.", 0), hitOf(run, "Will", 1), hitOf(run, "Will", 2)],
        marks: [], rejected: [], changes: new Map([["will", { moves: [adds("end", ". will"), removes("end", ". will")] }]]), pages: pageChars(run), others: placesFinder(run, searchChars),
      });
      expect(new Set(will?.spans.map(({ page, start }) => `${page}:${start}`)).size).toBe(3);
      const jane = [line("Jane Roe Jane Roe Jane signs")];
      expect(approvedWith(jane, [hitOf(jane, "Jane Roe", 0)], { "jane roe": { moves: [adds("end", " jane")] } })).toEqual(["██████████████████████ signs"]);
      const three = [line("Jane Roe and Jane Roe and Jane Roe")];
      expect(approvedWith(three, [0, 1, 2].map((nth) => hitOf(three, "Jane Roe", nth)), { "jane roe": { moves: [adds("end", " and jane roe")] } })).toEqual(["██████████████████████████████████"]);
    });

    test("a joined place the user moved an edge of stays once the others go", () => {
      const texts = [line("John Smith Invoice"), line("Mr John Smith now"), line("Pay John Smith")];
      expect(reads(texts, [hitOf(texts, "John Smith Invoice")], "john smith invoice", removes("end", " invoice"), adds("start", "mr "), adds("end", " invoice"))).toEqual(["+1:0 Mr John Smith"]);
    });

    test("a row can widen over a place another row's edge has left", () => {
      const kumar = [line("Mr Kumar Shaji here"), line("Shaji there")];
      const listed = rows(kumar, [hitOf(kumar, "Kumar Shaji"), hitOf(kumar, "Shaji", 1)], { "kumar shaji": { moves: [removes("end", " shaji")] }, shaji: { moves: [adds("start", "kumar ")] } });
      expect(listed.find(({ key }) => key === "shaji")).toEqual({ key: "shaji", places: 1, more: ["+0:3 Kumar Shaji"] });
    });

    test("a place is listed unticked while a row left out for a longer value keeps it visible", () => {
      const texts = [line("Mr Ed Shaji Rao now")];
      const hits = ["Ed Shaji Rao", "Ed Shaji", "Rao"].map((text) => hitOf(texts, text));
      const changes = { "ed shaji rao": { ticked: false, moves: [removes("end", " shaji rao")] }, rao: { moves: [adds("start", "ed shaji ")] } };
      const listed = resolve({ hits, marks: [], rejected: [], changes: new Map(Object.entries(changes)), pages: pageChars(texts), others: placesFinder(texts, searchChars) });
      expect(listed.map(({ key, ticks }) => [key, ticks])).toEqual([["ed shaji", [true]], ["rao", [false]]]);
    });

    test("every place an approval hides is listed, also where the value as found was left visible or is another row's", () => {
      const texts = [line("SHAJI P here"), line("SHAJI P there"), line("SHAJI alone")];
      const [row] = resolve({ hits: [hitOf(texts, "SHAJI", 0)], marks: [markOf(texts, 2, "SHAJI", 2)], visible: [markOf(texts, 1, "SHAJI", 1)], rejected: [], changes: new Map([["shaji", { moves: [adds("end", " p")] }]]), pages: pageChars(texts), others: placesFinder(texts, searchChars) });
      expect(row?.moreSpans.map(({ page, key }) => [page, key])).toEqual([[1, "shaji p"]]);
      const names = [line("Mr SHAJI Nair"), line("SHAJI Nair three")];
      const listed = rows(names, [hitOf(names, "Mr SHAJI"), hitOf(names, "SHAJI", 1)], { "mr shaji": { moves: [removes("start", "mr "), adds("end", " nair")] }, shaji: { ticked: false } });
      expect(listed.find(({ key }) => key === "mr shaji")?.more).toEqual(["+1:0 SHAJI Nair"]);
    });
  });

  test("the places a shortened value gains go again once its edge is put back", () => {
    const hits = [hitOf(form, "SHAJI P", 0)];
    const over = (...moves: NonNullable<FindingChange["moves"]>) => rows(form, hits, { "shaji p": { moves } })[0]?.more;
    expect(over({ edge: "end", removes: " p" })).toEqual(["+1:2 SHAJI", "+2:0 shaji"]);
    expect(over({ edge: "end", removes: " p" }, { edge: "end", adds: " p" })).toEqual(["+1:2 SHAJI P"]);
    expect(over({ edge: "end", removes: " p" }, { edge: "end", adds: " p" }, { edge: "end", removes: " p" })).toEqual(["+1:2 SHAJI", "+2:0 shaji"]);
    // A place that joined can have its own edge moved.
    expect(over({ edge: "end", removes: " p" }, { edge: "end", adds: "." }, { edge: "end", adds: "n" })?.length).toBe(2);
  });
});
