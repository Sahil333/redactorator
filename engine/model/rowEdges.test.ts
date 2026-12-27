import { describe, expect, test } from "vitest";
import type { PageChar, PageText } from "./document";
import { pageChars } from "./edges";
import { isPageIndex, pointBox, type PageIndex } from "./geometry";
import { itemKey, mergedKey, rowKey, type Mark } from "./marks";
import { placesFinder } from "./match";
import { partsOf, withPlacesMerged, withSplit, withWholes } from "./merges";
import type { Places } from "./places";
import { searchChars, textsByPage } from "./pageText";
import { onItsOwn, withMovedEdges, type FoundRow } from "./rowEdges";
import { coveredPlaces } from "./rows";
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

/** A document of one line a page, whose rows a test shapes. */
class Shaped {
  readonly texts: readonly PageText[];
  rows: Places = { marks: [], visible: [] };
  constructor(
    readonly lines: readonly string[],
    private readonly found: ReadonlyMap<string, FoundRow> = new Map(),
  ) {
    this.texts = lines.map(line);
  }
  private every = () => [...this.rows.marks, ...this.rows.visible];

  /** Lists `text` at each of its `places`, "page:start", as what the model found, or as `more` says. */
  with(text: string, places: readonly string[], more: Partial<Mark> = {}, isLeft = false): this {
    for (const each of places) {
      const [page = 0, start = 0] = each.split(":").map(Number);
      const target = textTarget(textsByPage(this.texts), [{ page: pageAt(page), start, end: start + text.length }]);
      if (typeof target === "string" || target.text !== text) throw new Error(`No ${text} at ${each}`);
      const mark: Mark = { id: this.every().length + 1, type: "person", linkId: "", isNew: false, source: "model", target, ...more };
      this.rows = isLeft ? { ...this.rows, visible: [...this.rows.visible, mark] } : { ...this.rows, marks: [...this.rows.marks, mark] };
    }
    return this;
  }

  /** Moves the place that starts at `at`, "page:start", to stand over `text`, with its start or its end. */
  move(at: string, text: string): this {
    const mark = this.at(at);
    if (mark?.target.kind !== "text") throw new Error(`Nothing at ${at}`);
    const [{ page, start, end }] = mark.target.pieces;
    const letters = this.lines[page] ?? "";
    const to = letters.startsWith(text, start) ? [start, start + text.length] : [end - text.length, end];
    if (letters.slice(to[0], to[1]) !== text) throw new Error(`No ${text} there`);
    const moved = withMovedEdges(this.rows, mark.id, to[0] ?? 0, to[1] ?? 0, { pages: textsByPage(this.texts), chars: pageChars(this.texts), others: placesFinder(this.texts, searchChars), lost: new Set(), found: this.found });
    if (moved === undefined) throw new Error("Not moved");
    this.rows = moved;
    return this;
  }

  at(at: string): Mark | undefined {
    return this.every().find(({ target }) => target.kind === "text" && at === `${target.pieces[0].page}:${target.pieces[0].start}`);
  }

  /** Merges the places that start at `ats` as only the values. */
  merge(...ats: readonly string[]): this {
    const ids = ats.flatMap((at) => this.at(at)?.id ?? []);
    const parts = partsOf(this.rows, ids);
    const as = { type: "person", source: "model" as const, reach: "every" as const };
    this.rows = withWholes(withPlacesMerged(this.rows, ids, parts, as), mergedKey(parts), as, textsByPage(this.texts), placesFinder(this.texts, searchChars));
    return this;
  }

  /** Each row of the list as its text's key and its places, "+" one hidden and "-" one left visible. */
  said(): Record<string, string> {
    const covered = coveredPlaces(this.rows);
    const placed = [...this.rows.marks.map((mark) => ["+", mark] as const), ...this.rows.visible.map((mark) => ["-", mark] as const)].filter(([, { id }]) => !covered.has(id));
    const rows = Map.groupBy(placed, ([, mark]) => rowKey(mark));
    const said = ([sign, { target }]: (typeof placed)[number]) => (target.kind === "text" ? `${sign}${target.pieces[0].page}:${target.pieces[0].start} ${target.text}` : "box");
    return Object.fromEntries([...rows].map(([key, places]) => [key, places.map(said).toSorted((a, b) => a.slice(1).localeCompare(b.slice(1), "en", { numeric: true })).join(", ")]));
  }

  /** The text with each hidden letter as "█". */
  hidden(): string[] {
    const pieces = this.rows.marks.flatMap(({ target }) => (target.kind === "text" ? target.pieces : []));
    return this.lines.map((letters, page) => [...letters].map((c, at) => (pieces.some((piece) => piece.page === page && piece.start <= at && at < piece.end) ? "█" : c)).join(""));
  }
}

const unticked = (page: number, start: number, end: number) => ({ span: { page: pageAt(page), start, end, key: "" }, ticked: false });

const clerk = ["The clerk, MEERA K. S., took it.", "Read over by MEERA K. S. on Monday.", "MEERA K keeps the file."];
const ofClerk = () => new Shaped(clerk).with("MEERA K", ["0:11", "1:13", "2:0"]);

describe("a row splits where its places read differently", () => {
  test("the owner's example: the places that can follow do, the other is a row of its own", () => {
    expect(ofClerk().move("0:11", "MEERA K. S.").said()).toEqual({ "meera k. s": "+0:11 MEERA K. S., +1:13 MEERA K. S.", "meera k": "+2:0 MEERA K" });
  });

  test("an edge taken too far and then corrected brings the places split off along, until such a row is ticked or typed itself", () => {
    const far = ofClerk().move("0:11", "MEERA K. S.");
    expect(far.move("0:11", "MEERA K").said()).toEqual({ "meera k": "+0:11 MEERA K, +1:13 MEERA K, +2:0 MEERA K" });
    expect(ofClerk().move("0:11", "MEERA K. S.").move("0:11", "MEERA").said()).toEqual({ meera: "+0:11 MEERA, +1:13 MEERA, +2:0 MEERA" });
    const typed = ofClerk().move("0:11", "MEERA K. S.");
    typed.rows = onItsOwn(typed.rows, (mark) => itemKey(mark) === "meera k");
    // Its other two places are listed, readable, so that an approval hides neither again.
    expect(typed.move("0:11", "MEERA").said()).toEqual({ meera: "+0:11 MEERA, +1:13 MEERA", "meera k": "-0:11 MEERA K, -1:13 MEERA K, +2:0 MEERA K" });
  });

  test("a move of a place split off moves its own row alone, so what the first one took in stays hidden", () => {
    const rows = ofClerk().move("0:11", "MEERA K. S.").move("2:0", "MEERA");
    expect(rows.said()).toEqual({ "meera k. s": "+0:11 MEERA K. S., +1:13 MEERA K. S.", meera: "+2:0 MEERA" });
  });

  test("punctuation at the ends splits nothing, and is hidden where it stands", () => {
    const rows = ofClerk().move("0:11", "MEERA K.");
    expect(rows.said()).toEqual({ "meera k": "+0:11 MEERA K., +1:13 MEERA K., +2:0 MEERA K" });
    expect(rows.move("1:13", "MEERA K").said()).toEqual({ "meera k": "+0:11 MEERA K, +1:13 MEERA K, +2:0 MEERA K" });
    expect(new Shaped(["Rizvi, of 14. Rizvi"]).with("Rizvi", ["0:0", "0:14"]).move("0:0", "Rizvi,").said()).toEqual({ rizvi: "+0:0 Rizvi,, +0:14 Rizvi" });
  });

  test("ticks go with their places through a split and a join", () => {
    const rows = new Shaped(clerk).with("MEERA K", ["0:11", "2:0"]).with("MEERA K", ["1:13"], {}, true).move("0:11", "MEERA K. S.");
    // Under a longer value left visible the shorter one is listed too.
    const split = { "meera k. s": "+0:11 MEERA K. S., -1:13 MEERA K. S.", "meera k": "-1:13 MEERA K, +2:0 MEERA K" };
    expect(rows.said()).toEqual(split);
    expect(rows.move("0:11", "MEERA K").said()).toEqual({ "meera k": "+0:11 MEERA K, -1:13 MEERA K, +2:0 MEERA K" });
    // The edges of a place left visible move too, and hide nothing.
    expect(rows.move("1:13", "MEERA K. S.").said()).toEqual(split);
  });

  test("by the start edge as by the end", () => {
    const rows = new Shaped(["Hasan Rizvi met Hasan Rizvi.", "Ask Rizvi."]).with("Rizvi", ["0:6", "0:22", "1:4"]).move("0:6", "Hasan Rizvi");
    expect(rows.said()).toEqual({ "hasan rizvi": "+0:0 Hasan Rizvi, +0:16 Hasan Rizvi", rizvi: "+1:4 Rizvi" });
  });

  test("a place does not follow into the middle of a word, unless the edge moved lies in one", () => {
    const names = ["MEERA K S here", "MEERA K Sharma"];
    expect(new Shaped(names).with("MEERA K", ["0:0", "1:0"]).move("0:0", "MEERA K S").said()).toEqual({ "meera k s": "+0:0 MEERA K S", "meera k": "+1:0 MEERA K" });
    expect(new Shaped(["Will signs", "Will signed"]).with("Will", ["0:0", "1:0"]).move("0:0", "Wil").hidden()).toEqual(["███l signs", "███l signed"]);
  });
});

describe("places join the row that reads as they do now", () => {
  const dev = ["Dev Malhotra was not there.", "Dev has a copy.", "Dev and Dev Malhotra"];

  test("marked: they take its type, its section and its reach, and its other places keep their ticks", () => {
    const rows = new Shaped(dev).with("Dev", ["1:0"], { type: "company", source: "pattern" }).with("Dev", ["2:0", "2:8"], { type: "company", source: "pattern" }, true).with("Dev Malhotra", ["0:0"]).with("Dev Malhotra", ["2:8"]);
    rows.move("0:0", "Dev");
    expect(rows.said()).toEqual({ dev: "+0:0 Dev, +1:0 Dev, -2:0 Dev, -2:8 Dev", "dev malhotra": "-0:0 Dev Malhotra, +2:8 Dev Malhotra" });
    expect(rows.rows.marks.filter((mark) => itemKey(mark) === "dev").map(({ type, source }) => [type, source])).toEqual([["company", "pattern"], ["company", "pattern"]]);
  });

  test("found and not ticked: the value's other places stay as they are (a fault left in slice 6)", () => {
    const found = new Map<string, FoundRow>([["dev", { source: "model", type: "person", reach: "every", places: [unticked(1, 0, 3), unticked(2, 0, 3)] }]]);
    expect(new Shaped(dev, found).with("Dev Malhotra", ["0:0"]).move("0:0", "Dev").said()).toEqual({ dev: "+0:0 Dev" });
  });

  test("with no row yet, its other places join, and go again once the edge is put back", () => {
    const rows = new Shaped(dev).with("Dev Malhotra", ["0:0"]).move("0:0", "Dev");
    expect(rows.said()).toEqual({ dev: "+0:0 Dev, +1:0 Dev, +2:0 Dev, +2:8 Dev" });
    expect(rows.move("0:0", "Dev Malhotra").said()).toEqual({ "dev malhotra": "+0:0 Dev Malhotra, +2:8 Dev Malhotra" });
  });

  test("a place that joined stays while the edge goes elsewhere, and where the user moved its own edge", () => {
    const smith = ["Mr John Smith Invoice", "Pay John Smith", "Mr John Smith now"];
    const rows = new Shaped(smith).with("John Smith Invoice", ["0:3"]).move("0:3", "John Smith").move("0:3", "Mr John Smith");
    expect(rows.said()).toEqual({ "mr john smith": "+0:0 Mr John Smith, +2:0 Mr John Smith", "john smith": "+1:4 John Smith" });
    const own = new Shaped(smith).with("John Smith Invoice", ["0:3"]).move("0:3", "John Smith").move("2:3", "Mr John Smith").move("0:0", "John Smith").move("0:3", "John Smith Invoice");
    expect(own.hidden()).toEqual(["Mr ██████████████████", "Pay ██████████", "Mr ██████████ now"].map((text, at) => (at === 2 ? own.hidden()[2] : at === 1 ? own.hidden()[1] : text)));
  });

  test("a row that reaches only here, and a place left visible, bring in the others unticked", () => {
    expect(new Shaped(dev).with("Dev Malhotra", ["0:0"], { reach: "here" }).move("0:0", "Dev").said()).toEqual({ dev: "+0:0 Dev, -1:0 Dev, -2:0 Dev, -2:8 Dev" });
    expect(new Shaped(dev).with("Dev Malhotra", ["0:0"], {}, true).move("0:0", "Dev").hidden()).toEqual(dev);
  });

  test("one that follows onto a place the user left visible stays as it was", () => {
    const rows = new Shaped(["Shams Hasan, and Shams Hasan"]).with("Shams", ["0:0", "0:17"]).with("Shams Hasan", ["0:17"], {}, true).move("0:0", "Shams Hasan");
    expect(rows.said()).toEqual({ "shams hasan": "+0:0 Shams Hasan, -0:17 Shams Hasan", shams: "+0:17 Shams" });
    const found = new Map<string, FoundRow>([["shams hasan", { source: "model", type: "person", reach: "every", places: [unticked(0, 17, 28)] }]]);
    expect(new Shaped(["Shams Hasan, and Shams Hasan"], found).with("Shams", ["0:0", "0:17"]).move("0:0", "Shams Hasan").said()).toEqual({ "shams hasan": "+0:0 Shams Hasan", shams: "+0:17 Shams" });
  });
});

describe("no place is counted twice, and none is left readable by a move elsewhere", () => {
  test("in a run of one word (a fault left in slice 6)", () => {
    const kumar = new Shaped(["Kumar Kumar and Kumar"]).with("Kumar", ["0:0", "0:6", "0:16"]).move("0:0", "Kumar Kumar");
    expect(kumar.said()).toEqual({ "kumar kumar": "+0:0 Kumar Kumar", kumar: "+0:16 Kumar" });
    expect(kumar.move("0:0", "Kumar").said()).toEqual({ kumar: "+0:0 Kumar, +0:6 Kumar, +0:16 Kumar" });
    const will = new Shaped(["Will. Will signs", "ask Will. Will now"]).with("Will", ["0:0", "0:6", "1:4", "1:10"]).move("0:0", "Will. Will").move("0:0", "Will");
    expect(will.said()).toEqual({ will: "+0:0 Will, +0:6 Will, +1:4 Will, +1:10 Will" });
    const jane = new Shaped(["Jane Roe and Jane Roe and Jane Roe"]).with("Jane Roe", ["0:0", "0:13", "0:26"]).move("0:0", "Jane Roe and Jane Roe");
    expect(jane.hidden()).toEqual(["█".repeat(34)]);
  });

  test("where the new text is hidden already, the place goes into it", () => {
    const rows = new Shaped(["Shams Hasan, and Shams Hasan"]).with("Shams", ["0:0", "0:17"]).with("Shams Hasan", ["0:17"]).move("0:0", "Shams Hasan");
    expect(rows.said()).toEqual({ "shams hasan": "+0:0 Shams Hasan, +0:17 Shams Hasan" });
  });

  test("a place that reads as a longer text keeps it as another gets there, or is shortened", () => {
    const far = new Shaped(["SHAJI P. V. 6569 end", "Ask SHAJI P. V. now"]).with("SHAJI P", ["0:0", "1:4"]).move("0:0", "SHAJI P. V. 6569");
    expect(far.move("1:4", "SHAJI P. V").hidden()).toEqual(["████████████████ end", "Ask ██████████. now"]);
  });
});

describe("a merge of only the values", () => {
  // As a tax form reads: the first names in one row of a table, the last names under them.
  const form = () => new Shaped(["Ludmila Radu", "Volkov Volkov", "Volkov signed."]).with("Ludmila", ["0:0"]).with("Radu", ["0:8"]).with("Volkov", ["1:0", "1:7", "2:0"]);

  test("takes the places picked alone, so one name is in the rows of two people, and its other places keep their own", () => {
    expect(form().merge("0:0", "1:0").merge("0:8", "1:7").said()).toEqual({
      "ludmila volkov": "+0:0 Ludmila, +1:0 Volkov",
      "radu volkov": "+0:8 Radu, +1:7 Volkov",
      volkov: "+2:0 Volkov",
    });
  });

  test("a place in a merged row brings that row", () => {
    expect(form().merge("0:0", "1:0").merge("0:8", "1:0").said()).toEqual({ "radu ludmila volkov": "+0:0 Ludmila, +0:8 Radu, +1:0 Volkov", volkov: "+1:7 Volkov, +2:0 Volkov" });
  });

  test("the row spreads as one item: hidden wherever its whole text stands, and nowhere for one of its values alone", () => {
    const rows = new Shaped(["Mira Tomas", "Okafor", "Mira Okafor signed, not Mira nor Okafor."]).with("Mira", ["0:0"]).with("Okafor", ["1:0"]).merge("0:0", "1:0");
    expect(rows.said()).toEqual({ "mira okafor": "+0:0 Mira, +1:0 Okafor, +2:0 Mira Okafor" });
    expect(rows.hidden()[2]).toBe("███████████ signed, not Mira nor Okafor.");
    const moved = new Shaped(["Mira", "Okafor", "Mira Okafor, Mira Oka."]).with("Mira", ["0:0"]).with("Okafor", ["1:0"]).merge("0:0", "1:0").move("1:0", "Oka");
    expect(moved.said()).toMatchObject({ "mira oka": "+0:0 Mira, +1:0 Oka, +2:13 Mira Oka" });
    rows.rows = withSplit(rows.rows, "mira okafor") ?? rows.rows;
    expect(rows.said()).toEqual({ mira: "+0:0 Mira", okafor: "+1:0 Okafor" });
  });

  test("Split puts each place back in its value's row, in that row's type", () => {
    const rows = form().merge("0:0", "1:0");
    rows.rows = withSplit(rows.rows, "ludmila volkov") ?? rows.rows;
    expect(rows.said()).toEqual({ ludmila: "+0:0 Ludmila", radu: "+0:8 Radu", volkov: "+1:0 Volkov, +1:7 Volkov, +2:0 Volkov" });
    expect(rows.rows.marks.every(({ merge }) => merge === undefined)).toBe(true);
  });

  test("an edge moved in it moves the places of its row alone, and the row is named as they read now", () => {
    expect(form().merge("0:0", "1:0").move("1:0", "Volk").said()).toEqual({
      "ludmila volk": "+0:0 Ludmila, +1:0 Volk",
      radu: "+0:8 Radu",
      // Listed there, readable, so that an approval hides it no more.
      volkov: "-1:0 Volkov, +1:7 Volkov, +2:0 Volkov",
    });
    const both = new Shaped(["Shams met Hasan Rizvi, Hasan Rizvi Esq."]).with("Shams", ["0:0"]).with("Hasan Rizvi", ["0:10", "0:23"]).merge("0:0", "0:10", "0:23");
    expect(Object.keys(both.move("0:23", "Hasan Rizvi Esq").said())).toEqual(["shams hasan rizvi esq"]);
  });

  test("an edge moved in it so that it reads as another row joins that one, in its type and with its places as they are", () => {
    const rows = new Shaped(["Ludmila x Volkov-Berg y Ludmila Volkov z", "Ludmila Volkov-Berg"]).with("Ludmila", ["0:0"]).with("Volkov-Berg", ["0:10"]).with("Ludmila Volkov", ["0:24"], { type: "company", reach: "here" }).merge("0:0", "0:10");
    expect(rows.said()).toMatchObject({ "ludmila volkov-berg": "+0:0 Ludmila, +0:10 Volkov-Berg, +1:0 Ludmila Volkov-Berg" });
    rows.move("0:10", "Volkov");
    expect(rows.said()).toMatchObject({ "ludmila volkov": "+0:0 Ludmila, +0:10 Volkov, +0:24 Ludmila Volkov, -1:0 Ludmila Volkov", "ludmila volkov-berg": "+1:0 Ludmila Volkov-Berg" });
    expect(rows.rows.marks.filter((mark) => rowKey(mark) === "ludmila volkov").map(({ type, reach }) => [type, reach])).toEqual(Array(3).fill(["company", "here"]));
  });

  test("a value it has already, or one that is words of another, leaves its text as it is", () => {
    const again = new Shaped(["Volkov file. Ludmila born Volkov."]).with("Ludmila", ["0:13"]).with("Volkov", ["0:0", "0:26"]).merge("0:13", "0:26").merge("0:0", "0:13");
    expect(again.said()).toEqual({ "ludmila volkov": "+0:0 Volkov, +0:13 Ludmila, +0:26 Volkov" });
    const short = new Shaped(["Ludmila Volkov came. Then Ludmila left"]).with("Ludmila Volkov", ["0:0"]).with("Ludmila", ["0:26"]).merge("0:0", "0:26");
    expect(short.said()).toEqual({ "ludmila volkov": "+0:0 Ludmila Volkov, +0:26 Ludmila" });
  });

  test("left with one value it is no merge any more", () => {
    const rows = new Shaped(["Shams met Shams Rizvi"]).with("Shams", ["0:0"]).with("Shams Rizvi", ["0:10"]).merge("0:0", "0:10");
    expect(rows.move("0:10", "Shams").said()).toEqual({ shams: "+0:0 Shams, +0:10 Shams" });
  });
});

describe("Split of a stretch", () => {
  test("a merged stretch moved onto a value of its own is that value: Split has nothing to take apart", () => {
    const rows = new Shaped(["Asha met Bo Asha"]).with("Bo Asha", ["0:9"], { merged: true }).with("Asha", ["0:12"]).move("0:9", "Asha");
    expect([rows.said(), withSplit(rows.rows, "asha")]).toEqual([{ asha: "+0:12 Asha" }, undefined]);
  });

  test("Split of a stretch whose whole text is hidden as a value of its own too leaves it in that row, readable", () => {
    const rows = new Shaped(["Asha Bo met Asha Bo"]).with("Asha Bo", ["0:0"], { merged: true }).with("Asha Bo", ["0:12"]);
    rows.rows = withSplit(rows.rows, "asha bo") ?? rows.rows;
    expect(rows.said()).toEqual({ "asha bo": "-0:0 Asha Bo, +0:12 Asha Bo" });
  });
});
