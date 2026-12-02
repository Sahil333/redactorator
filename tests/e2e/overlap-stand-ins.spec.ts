// The nine overlap cases of docs/designs/pseudonyms-and-restore.md (Technical Plan, section 5), and a
// stretch with no run: each made in Pseudonymise by the real app and judged by the outside checker;
// the table of stand-ins it saves is read back.
import { expect, type Page } from "@playwright/test";
import { downloadIn, dragAcrossPages, drawBox, firstProject, fixturePath, markText, openApp, openPdf, pickType, projectFolder, show, storedJson, type PointBox } from "./app";
import { test } from "./coverage";
import { judge } from "./oracle";

const HEIGHT = 792;
const region = (pageNumber: number, [x0, y0, x1, y1]: PointBox) => ({ page: pageNumber, box: [x0, HEIGHT - y1, x1, HEIGHT - y0] as const });
const orderOf = (standIn: string, before: string, after: string, page = 1) => ({ check: "order" as const, page, standIn, places: [{ before, after }] });

/** The project's table of stand-ins, as `[stand-in, text]` pairs in the order given. */
async function given(page: Page): Promise<[string, string][]> {
  const table = await storedJson(page, `${await projectFolder(page, firstProject)}/.redactorator/stand-ins.json`);
  const records = Reflect.get(Object(table), "given");
  return Array.isArray(records) ? records.map((record) => [Reflect.get(Object(record), "standIn"), Reflect.get(Object(record), "text")]) : [];
}

/** Opens `fixture` with `marks` made in order, and downloads it pseudonymised. */
async function pseudonymised(page: Page, fixture: string, marks: readonly (readonly [PointBox, string])[]): Promise<string> {
  await openApp(page);
  await openPdf(page, fixturePath(fixture));
  for (const [box, type] of marks) await markText(page, 1, box, type);
  return downloadIn(page, "Pseudonymise");
}

test("case A: a mark inside another is one stretch, the outer mark's", async ({ page }) => {
  const fixture = "fixtures/pseudonym-overlap-a.pdf";
  const name: PointBox = [113.4, 79.1, 243.4, 95.6];
  const output = await pseudonymised(page, fixture, [[name, "Person"], [[169.4, 79.1, 243.4, 95.6], "Person"]]);
  await judge(fixturePath(fixture), output, [
    { check: "absent", values: ["Anneliese Brandt-Okoye", "Brandt-Okoye"] },
    orderOf("PERSON_1", "Sent to ", " at noon."),
    { check: "stand-in", region: region(1, name), standIn: "PERSON_1" },
    { check: "positions", words: ["Anneliese Brandt-Okoye"] },
  ]);
  expect(await given(page)).toEqual([["PERSON_1", "Anneliese Brandt-Okoye"]]);
});

test("case B: the same characters marked with two types are one stretch of the type that comes first", async ({ page }) => {
  const fixture = "fixtures/pseudonym-overlap-b.pdf";
  const value: PointBox = [174.7, 79.1, 264.1, 95.6];
  const output = await pseudonymised(page, fixture, [[value, "Financial account"], [value, "Person"]]);
  await judge(fixturePath(fixture), output, [{ check: "absent", values: ["Juniper Holdings"] }, orderOf("PERSON_1", "account name ", " is still open."), { check: "stand-in", region: region(1, value), standIn: "PERSON_1" }]);
  expect(await given(page)).toEqual([["PERSON_1", "Juniper Holdings"]]);
});

test("case C: marks of one type that partly overlap are one stretch with the joined text", async ({ page }) => {
  const fixture = "fixtures/pseudonym-overlap-c.pdf";
  const output = await pseudonymised(page, fixture, [[[118, 79.1, 208.7, 95.6], "Person"], [[168, 79.1, 249.4, 95.6], "Person"]]);
  await judge(fixturePath(fixture), output, [
    { check: "absent", values: ["Rosalind Achebe-Nwosu", "Achebe"] },
    orderOf("PERSON_1", "Witness ", " signed the deed."),
    { check: "stand-in", region: region(1, [118, 79.1, 249.4, 95.6]), standIn: "PERSON_1" },
  ]);
  expect(await given(page)).toEqual([["PERSON_1", "Rosalind Achebe-Nwosu"]]);
});

test("case D: marks of two types that partly overlap are one stretch of the type with the most characters", async ({ page }) => {
  const fixture = "fixtures/pseudonym-overlap-d.pdf";
  const output = await pseudonymised(page, fixture, [[[126, 79.1, 208.7, 95.6], "Person"], [[185.4, 79.1, 312.1, 95.6], "Address"]]);
  await judge(fixturePath(fixture), output, [
    { check: "absent", values: ["Morwenna Pike", "Gull Lane"] },
    orderOf("ADDRESS_1", "Deliver to ", " today."),
    { check: "stand-in", region: region(1, [126, 79.1, 312.1, 95.6]), standIn: "ADDRESS_1" },
  ]);
  expect(await given(page)).toEqual([["ADDRESS_1", "Morwenna Pike, 7 Gull Lane, Truro"]]);
});

test("case E: a chain of overlapping marks is one stretch", async ({ page }) => {
  const fixture = "fixtures/pseudonym-overlap-e.pdf";
  const output = await pseudonymised(page, fixture, [
    [[116.7, 79.1, 208.1, 95.6], "Person"],
    [[167.4, 79.1, 252.1, 95.6], "Person"],
    [[211.4, 79.1, 299.4, 95.6], "Person"],
  ]);
  await judge(fixturePath(fixture), output, [
    { check: "absent", values: ["Delphine", "Moreau", "Laurent", "Vasseur"] },
    orderOf("PERSON_1", "Copy to ", " please."),
    { check: "stand-in", region: region(1, [116.7, 79.1, 299.4, 95.6]), standIn: "PERSON_1" },
  ]);
  expect(await given(page)).toEqual([["PERSON_1", "Delphine Moreau Laurent Vasseur"]]);
});

test("case F: a box over part of a stretch is boxed, and the rest of the stretch is one stand-in for the whole value", async ({ page }) => {
  const fixture = "fixtures/pseudonym-overlap-f.pdf";
  await openApp(page);
  await openPdf(page, fixturePath(fixture));
  await markText(page, 1, [116, 79.1, 242.7, 95.6], "Person");
  await drawBox(page, 1, [177.5, 77, 245, 98], "Redacted");
  const output = await downloadIn(page, "Pseudonymise");
  await judge(fixturePath(fixture), output, [
    { check: "absent", values: ["Evangeline", "Thistlewood"] },
    { check: "covered", word: "Thistlewood" },
    orderOf("PERSON_1", "Notified ", " by post."),
    { check: "stand-in", region: region(1, [116, 79.1, 176, 95.6]), standIn: "PERSON_1" },
  ]);
  expect(await given(page)).toEqual([["PERSON_1", "Evangeline Thistlewood"]]);
});

test("case G: a value over a line break, and one over a page break, are each written once, in their widest run", async ({ page }) => {
  const fixture = "fixtures/pseudonym-overlap-g.pdf";
  await openApp(page);
  await openPdf(page, fixturePath(fixture));
  await page.getByRole("button", { name: "Select text" }).click();
  await dragAcrossPages(page, [1, 224.4, 87], [1, 133.7, 107]);
  await pickType(page, "Person");
  await dragAcrossPages(page, [1, 285.1, 107], [2, 151, 87]);
  await pickType(page, "Person");
  const output = await downloadIn(page, "Pseudonymise");
  await judge(fixturePath(fixture), output, [
    { check: "absent", values: ["Wilhelmina", "Castellanos", "Augustin", "Beaumont-Ray"] },
    orderOf("PERSON_1", "witnessed by ", " at the office"),
    orderOf("PERSON_2", "", " in trust.", 2),
    { check: "stand-in", region: region(1, [72, 99.1, 134.7, 115.6]), standIn: "PERSON_1" },
    { check: "stand-in", region: region(2, [72, 79.1, 152, 95.6]), standIn: "PERSON_2" },
  ]);
  expect(await given(page)).toEqual([
    ["PERSON_1", "Wilhelmina Castellanos"],
    ["PERSON_2", "Augustin Beaumont-Ray"],
  ]);
});

test("case H: a value that overlaps in one document only has the same stand-in in both", async ({ page }) => {
  const [first, second] = ["fixtures/pseudonym-overlap-h-1.pdf", "fixtures/pseudonym-overlap-h-2.pdf"];
  await openApp(page);
  await openPdf(page, fixturePath(first), fixturePath(second));
  await show(page, "pseudonym-overlap-h-1.pdf");
  await markText(page, 1, [136, 79.1, 268.1, 95.6], "Person");
  await markText(page, 1, [170, 79.1, 268.1, 95.6], "Person");
  const firstOutput = await downloadIn(page, "Pseudonymise");
  await show(page, "pseudonym-overlap-h-2.pdf");
  await markText(page, 1, [72, 79.1, 204, 95.6], "Person");
  const secondOutput = await downloadIn(page, "Pseudonymise");
  await judge(fixturePath(first), firstOutput, [{ check: "absent", values: ["Ottilie Fairbanks-Rhodes", "Fairbanks"] }, orderOf("PERSON_1", "The trustee ", " agreed."), { check: "stand-in", region: region(1, [136, 79.1, 268.1, 95.6]), standIn: "PERSON_1" }]);
  await judge(fixturePath(second), secondOutput, [{ check: "absent", values: ["Ottilie Fairbanks-Rhodes"] }, orderOf("PERSON_1", "", " wrote again in May."), { check: "stand-in", region: region(1, [72, 79.1, 204, 95.6]), standIn: "PERSON_1" }]);
  expect(await given(page)).toEqual([["PERSON_1", "Ottilie Fairbanks-Rhodes"]]);
});

test("case I: a value marked only inside a stretch gets no stand-in of its own", async ({ page }) => {
  const fixture = "fixtures/pseudonym-overlap-i.pdf";
  const email: PointBox = [116.7, 79.1, 243.6, 95.6];
  const output = await pseudonymised(page, fixture, [[email, "Email"], [[116.7, 79.1, 160, 95.6], "Person"]]);
  await judge(fixturePath(fixture), output, [{ check: "absent", values: ["jane.roe@example.com", "jane.roe"] }, orderOf("EMAIL_1", "Write to ", " for help."), { check: "stand-in", region: region(1, email), standIn: "EMAIL_1" }]);
  expect(await given(page)).toEqual([["EMAIL_1", "jane.roe@example.com"]]);
});

test("a stretch a removal covers whole gets no stand-in in the file, and keeps the record it was given", async ({ page }) => {
  const fixture = "fixtures/pseudonym-under-box.pdf";
  const name: PointBox = [112.7, 79.1, 221.4, 95.6];
  const output = await pseudonymised(page, fixture, [[name, "Person"], [name, "Redacted"]]);
  await judge(fixturePath(fixture), output, [{ check: "absent", values: ["Cornelius Abernathy", "PERSON_1"] }, { check: "covered", word: "Cornelius Abernathy" }, { check: "positions", words: ["Cornelius Abernathy"] }]);
  expect(await given(page)).toEqual([["PERSON_1", "Cornelius Abernathy"]]);
});

test("a box over a value's first letter is boxed, and the stand-in is written after it", async ({ page }) => {
  const fixture = "fixtures/pseudonym-box-clips.pdf";
  await openApp(page);
  await openPdf(page, fixturePath(fixture));
  await markText(page, 1, [132.7, 79.1, 273.4, 95.6], "Person");
  await drawBox(page, 1, [131, 77, 141, 98], "Redacted");
  const output = await downloadIn(page, "Pseudonymise");
  await judge(fixturePath(fixture), output, [
    { check: "absent", values: ["Seraphina Holloway-Grant", "eraphina"] },
    orderOf("PERSON_1", "The notary ", " sealed it."),
    { check: "stand-in", region: region(1, [141.5, 79.1, 273.4, 95.6]), standIn: "PERSON_1" },
  ]);
});
