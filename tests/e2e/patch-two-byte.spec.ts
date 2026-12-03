// Patch 0006's two-byte form, judged by the outside checker (AGENTS.md: a change to how the write path
// behaves comes with a leak fixture the checker judges). Restore writes a value in Greek, Cyrillic or
// Chinese into an AI's PDF in a composite font of the MuPDF build, the value already in the font's
// two-byte codes (/ReplaceCodes, vendor/mupdf/README.md). Here the keys are put by hand, as restore
// puts them, on fixtures/ai-scripts.pdf, with nothing of the app in between: each stand-in must be
// gone from the file, its value must read where it was, and every other letter must stay in place.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import * as mupdf from "mupdf";
import { fixturePath } from "./app";
import { judge } from "./oracle";

const FIXTURE = "fixtures/ai-scripts.pdf";
const LATIN_GREEK_CYRILLIC = new mupdf.Font("Helvetica");
const CJK = new mupdf.Font("zh-Hans");

/** Each stand-in on the fixture's page, the value written in its place, and the font of the value's script. */
const VALUES = [
  { standIn: "PERSON_1", value: "Αλέξανδρος Παπαδόπουλος", font: LATIN_GREEK_CYRILLIC },
  { standIn: "PERSON_2", value: "Иван Петров Ёлкин", font: LATIN_GREEK_CYRILLIC },
  { standIn: "PERSON_3", value: "陳美玲 黃志強", font: CJK },
] as const;

interface Read {
  readonly c: string;
  readonly origin: mupdf.Point;
  readonly quad: mupdf.Quad;
}

function charsOf(page: mupdf.Page): Read[] {
  const chars: Read[] = [];
  const text = page.toStructuredText("preserve-whitespace");
  try {
    text.walk({ onChar: (c, origin, _font, _size, quad) => chars.push({ c, origin, quad }) });
  } finally {
    text.destroy();
  }
  return chars;
}

/** The box around some characters' quads, in MuPDF's page space (y down). */
function boxOf(chars: readonly Read[]): mupdf.Rect {
  const xs = chars.flatMap(({ quad }) => [quad[0], quad[2], quad[4], quad[6]]);
  const ys = chars.flatMap(({ quad }) => [quad[1], quad[3], quad[5], quad[7]]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

test("patch 0006 writes Greek, Cyrillic and Chinese values in two-byte codes where their stand-ins were", async () => {
  const document = new mupdf.PDFDocument(readFileSync(fixturePath(FIXTURE)));
  const page = document.loadPage(0);
  const [, , , pageHeight] = page.getBounds();
  const chars = charsOf(page);
  const text = chars.map(({ c }) => c).join("");
  const fonts = new Map<mupdf.Font, mupdf.PDFObject>();
  const regions = VALUES.map(({ standIn, value, font }) => {
    const at = text.indexOf(standIn);
    const own = chars.slice(at, at + standIn.length);
    const [first] = own;
    const box = boxOf(own);
    if (at < 0 || first === undefined) throw new Error(`${standIn} is not on the fixture's page`);
    const annotation = page.createAnnotation("Redact");
    annotation.setRect([box[0] + 0.4, box[1] + 0.4, box[2] - 0.4, box[3] - 0.4]);
    const fontObject = fonts.get(font) ?? document.addFont(font);
    fonts.set(font, fontObject);
    const codes = [...value].flatMap((c) => {
      const gid = font.encodeCharacter(c);
      return [gid >> 8, gid & 0xff];
    });
    const keys = annotation.getObject();
    keys.put("ReplaceText", document.newString(value));
    keys.put("ReplaceCodes", document.newByteString(codes));
    keys.put("ReplaceFont", fontObject);
    // The page is not rotated, so its unrotated user space is page space turned upright.
    keys.put("ReplaceAt", [first.origin[0], pageHeight - first.origin[1]]);
    keys.put("ReplaceWidth", box[2] - box[0]);
    return { value, region: { page: 1, box: [box[0], pageHeight - box[3], box[2], pageHeight - box[1]] as const } };
  });
  page.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_NONE, mupdf.PDFPage.REDACT_LINE_ART_NONE, mupdf.PDFPage.REDACT_TEXT_REMOVE);
  const output = join(mkdtempSync(join(tmpdir(), "patch-two-byte-")), "restored.pdf");
  writeFileSync(output, document.saveToBuffer("garbage=4,compress").asUint8Array());

  // MuPDF reads each value back exactly.
  const restored = charsOf(new mupdf.PDFDocument(readFileSync(output)).loadPage(0)).map(({ c }) => c).join("");
  for (const { value } of VALUES) expect(restored).toContain(value);

  await judge(fixturePath(FIXTURE), output, [
    { check: "absent", values: VALUES.map(({ standIn }) => standIn) },
    ...regions.map(({ value, region }) => ({ check: "reads-as" as const, region, text: value })),
    { check: "positions", words: VALUES.map(({ standIn }) => standIn) },
  ]);
});
