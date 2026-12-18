// Where preparation says it refused a file (refusal.ts): the step, and the page where one page refused
// it. The app shows the code alone, so only the engine's answer shows it.
import { readFileSync } from "node:fs";
import * as mupdf from "mupdf";
import { expect, test } from "vitest";
import { prepareDocument } from ".";
import { checkPrepared } from "./check";

function fixture(name: string): ArrayBuffer {
  const file = readFileSync(new URL(`../../../fixtures/${name}`, import.meta.url));
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
}

test.each([
  ["visibility-expression.pdf", "annotations"],
  ["refused-jp2-without-codestream.pdf", "content"],
  ["refused-no-role.pdf", "allowlist"],
])("%s is refused at step %s, with no page", (name, step) => {
  expect(prepareDocument(fixture(name))).toEqual({ code: "prepare-failed", refused: { step } });
});

/** A document of one line on each page. */
function lines(texts: readonly string[]): mupdf.PDFDocument {
  const document = new mupdf.PDFDocument();
  const font = document.addSimpleFont(new mupdf.Font("Helvetica"));
  for (const text of texts) document.insertPage(-1, document.addPage([0, 0, 300, 300], 0, { Font: { F: font } }, `BT /F 12 Tf 20 200 Td (${text}) Tj ET`));
  return document;
}

test("a working copy that lost a letter on its second page is refused at the check, on that page; one with every letter, at the structural check", () => {
  const original = lines(["First page", "Second page"]);
  const lost = lines(["First page", "Second pag"]);
  // MuPDF's new document holds keys the allowlist does not keep.
  const whole = lines(["First page", "Second page"]);
  try {
    expect(checkPrepared(original, lost, new Map())).toEqual({ step: "check", page: 1 });
    expect(checkPrepared(original, whole, new Map())).toEqual({ step: "structure" });
  } finally {
    for (const document of [original, lost, whole]) document.destroy();
  }
});
