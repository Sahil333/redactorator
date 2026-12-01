// The spike's own fixtures: one page each, every value invented, each written in one way of
// writing text that the reading page and the leak entries do not cover. Each is built with the
// repo's MuPDF from a hand-written content stream, so the stream is exactly as described.
import * as mupdf from "mupdf";

export interface Fixture {
  readonly name: string;
  readonly how: string;
  readonly bytes: Uint8Array;
  /** Each value with its stand-in; `nth` picks one of several equal values (0 by default). */
  readonly values: readonly { value: string; standIn: string; nth?: number }[];
  /** Blank image pixels under the values (the scan case). */
  readonly image?: boolean;
}

const metrics = new mupdf.Font("Helvetica");
const width = (text: string, size = 11) => [...text].reduce((sum, c) => sum + metrics.advanceGlyph(metrics.encodeCharacter(c)), 0) * size;
const literal = (text: string) => `(${text.replace(/[\\()]/g, (c) => `\\${c}`)})`;

function helvetica(document: mupdf.PDFDocument) {
  const font = document.newDictionary();
  font.put("Type", document.newName("Font"));
  font.put("Subtype", document.newName("Type1"));
  font.put("BaseFont", document.newName("Helvetica"));
  font.put("Encoding", document.newName("WinAnsiEncoding"));
  return document.addObject(font);
}

function build(content: string, extra: (document: mupdf.PDFDocument, resources: mupdf.PDFObject) => void = () => {}): Uint8Array {
  const document = new mupdf.PDFDocument();
  const resources = document.newDictionary();
  const fonts = document.newDictionary();
  fonts.put("F1", helvetica(document));
  resources.put("Font", fonts);
  extra(document, resources);
  document.insertPage(-1, document.addPage([0, 0, 612, 300], 0, resources, content));
  return document.saveToBuffer("compress=no,garbage=4").asUint8Array().slice();
}

/** A form XObject holding one line of text, drawn `uses` times. */
function formFixture(uses: number): Uint8Array {
  const draws = Array.from({ length: uses }, (_, at) => `q 1 0 0 1 72 ${220 - at * 60} cm /Fm0 Do Q`).join("\n");
  return build(`BT /F1 11 Tf 72 250 Td ${literal("A form follows, then the same form again.")} Tj ET\n${draws}\n`, (document, resources) => {
    const formResources = document.newDictionary();
    const fonts = document.newDictionary();
    fonts.put("F1", helvetica(document));
    formResources.put("Font", fonts);
    const form = document.addStream(`BT /F1 11 Tf 0 0 Td ${literal("The tenant Rosalind Achebe signed the lease.")} Tj ET`, {
      Type: "XObject",
      Subtype: "Form",
      BBox: [0, -5, 400, 15],
      Resources: formResources,
    });
    const xobjects = document.newDictionary();
    xobjects.put("Fm0", form);
    resources.put("XObject", xobjects);
  });
}

/** A grey "scan": dark bars where each line's words are, with an invisible text layer over it. */
function scanFixture(): Uint8Array {
  const lines = ["The claimant Bartholomew Nwosu", "lives at 9 Kestrel Row, Bath."];
  return build(
    `q 612 0 0 300 0 0 cm /Im0 Do Q\nBT 3 Tr /F1 11 Tf 72 250 Td ${lines.map((line, at) => `${at === 0 ? "" : "0 -15 Td "}${literal(line)} Tj`).join(" ")} ET\n`,
    (document, resources) => {
      const width = 612;
      const height = 300;
      const pixmap = new mupdf.Pixmap(mupdf.ColorSpace.DeviceGray, [0, 0, width, height], false);
      pixmap.clear(255);
      const pixels = pixmap.getPixels();
      lines.forEach((line, at) => {
        const baseline = 50 + at * 15; // pixel rows run down from the top
        let x = 72;
        for (const c of line) {
          const advance = metrics.advanceGlyph(metrics.encodeCharacter(c)) * 11;
          if (c !== " ") for (let y = baseline - 8; y < baseline; y++) for (let px = Math.round(x); px < Math.round(x + advance) - 1; px++) pixels[y * width + px] = 40;
          x += advance;
        }
      });
      const xobjects = document.newDictionary();
      xobjects.put("Im0", document.addImage(new mupdf.Image(pixmap)));
      resources.put("XObject", xobjects);
    },
  );
}

function identityH(): Uint8Array {
  const document = new mupdf.PDFDocument();
  const font = new mupdf.Font("Helvetica");
  const resources = document.newDictionary();
  const fonts = document.newDictionary();
  fonts.put("F2", document.addFont(font));
  resources.put("Font", fonts);
  const hex = (text: string) => `<${[...text].map((c) => font.encodeCharacter(c).toString(16).padStart(4, "0")).join("")}>`;
  const encoded = `BT /F2 11 Tf 72 250 Td ${hex("The payee Ingrid Solberg-Haas will be paid by")} Tj 0 -15 Td ${hex("transfer to 77-01-42 55519023 on Monday.")} Tj ET\n`;
  document.insertPage(-1, document.addPage([0, 0, 612, 300], 0, resources, encoded));
  document.subsetFonts();
  return document.saveToBuffer("compress=no,garbage=4").asUint8Array().slice();
}

export function fixtures(): Fixture[] {
  return [
    {
      name: "relative-moves",
      how: "One text object, one Tj per line, Td moves between lines",
      bytes: build(`BT /F1 11 Tf 72 250 Td ${literal("Send the signed letter to Cornelius Abernathy before Friday.")} Tj 0 -15 Td ${literal("His phone is 0161 496 0123 and he answers after noon.")} Tj ET\n`),
      values: [
        { value: "Cornelius Abernathy", standIn: "PERSON_1" },
        { value: "0161 496 0123", standIn: "PHONE_1" },
      ],
    },
    {
      name: "tm-per-run",
      how: "A text matrix (Tm) for each word",
      bytes: build(
        `BT /F1 11 Tf ${["The", "account", "holder", "Philippa", "Oyelaran-Smith", "signed", "it."]
          .reduce<{ x: number; ops: string[] }>(({ x, ops }, word) => ({ x: x + width(word) + 3.06, ops: [...ops, `1 0 0 1 ${x.toFixed(3)} 250 Tm ${literal(word)} Tj`] }), { x: 72, ops: [] })
          .ops.join(" ")} ET\n`,
      ),
      values: [{ value: "Philippa Oyelaran-Smith", standIn: "PERSON_1" }],
    },
    {
      name: "kerned-array",
      how: "TJ arrays with a kerning number every few letters, the value split across strings",
      bytes: build(`BT /F1 11 Tf 72 250 Td [(Paid t) 20 (o Ja) -15 (cqueline B) 30 (eaumont-Ra) 12 (y on Mon) 25 (day.)] TJ 0 -15 Td [(Card ) 10 (4929 ) -20 (1234 5) 15 (678 9012) 30 ( was used.)] TJ ET\n`),
      values: [
        { value: "Jacqueline Beaumont-Ray", standIn: "PERSON_1" },
        { value: "4929 1234 5678 9012", standIn: "ACCOUNT_1" },
      ],
    },
    {
      name: "word-per-show",
      how: "One Tj for each word, no space characters, words placed by Td",
      bytes: build(
        `BT /F1 11 Tf 72 250 Td ${["The", "witness", "was", "Ottoline", "Fairweather", "of", "Leeds."]
          .map((word, at, words) => `${at === 0 ? "" : `${(width(words[at - 1] ?? "") + 3.06).toFixed(3)} 0 Td `}${literal(word)} Tj`)
          .join(" ")} ET\n`,
      ),
      values: [{ value: "Ottoline Fairweather", standIn: "PERSON_1" }],
    },
    {
      name: "split-two-shows",
      how: "A value split over two Tj in one text object",
      bytes: build(`BT /F1 11 Tf 72 250 Td (Please pay Maximilian Ha) Tj (rtwell-Jones today.) Tj ET\n`),
      values: [{ value: "Maximilian Hartwell-Jones", standIn: "PERSON_1" }],
    },
    {
      name: "split-two-objects",
      how: "A value split over two text objects on one line",
      bytes: build(
        `BT /F1 11 Tf 72 250 Td (Please pay Maximilian Ha) Tj ET\nBT /F1 11 Tf ${(72 + width("Please pay Maximilian Ha")).toFixed(3)} 250 Td (rtwell-Jones today.) Tj ET\n`,
      ),
      values: [{ value: "Maximilian Hartwell-Jones", standIn: "PERSON_1" }],
    },
    { name: "identity-h", how: "A composite font (Type0, Identity-H), two-byte glyph codes", bytes: identityH(), values: [{ value: "Ingrid Solberg-Haas", standIn: "PERSON_1" }, { value: "77-01-42 55519023", standIn: "ACCOUNT_1" }] },
    {
      name: "spacing-scaling",
      how: "Character spacing 1.2, word spacing 4, horizontal scaling 80",
      bytes: build(`BT /F1 11 Tf 1.2 Tc 4 Tw 80 Tz 72 250 Td (The adviser Evangeline Thistlewood will call.) Tj 0 -15 Td (Her line is 020 7946 0321 on weekdays.) Tj ET\n`),
      values: [
        { value: "Evangeline Thistlewood", standIn: "PERSON_1" },
        { value: "020 7946 0321", standIn: "PHONE_1" },
      ],
    },
    {
      name: "rise",
      how: "The value raised by a text rise (Ts 3), the text around it on the baseline",
      bytes: build(`BT /F1 11 Tf 72 250 Td (Signed by ) Tj 3 Ts (Augustina Pemberton) Tj 0 Ts ( in the presence of a witness.) Tj ET\n`),
      values: [{ value: "Augustina Pemberton", standIn: "PERSON_1" }],
    },
    {
      name: "matrix-scale-rotate",
      how: "A text matrix that scales (Tf 1 with Tm 11 0 0 11), one turned 90 degrees, one turned 30 degrees",
      bytes: build(
        `BT /F1 1 Tf 11 0 0 11 72 250 Tm (Refer the file to Leopold Kowalczyk today.) Tj ET\nBT /F1 11 Tf 0 1 -1 0 560 40 Tm (Reviewer: Marisol Etxeberria) Tj ET\nBT /F1 11 Tf 0.866 0.5 -0.5 0.866 72 80 Tm (Copy to Dorothea Vanstone please.) Tj ET\n`,
      ),
      values: [
        { value: "Leopold Kowalczyk", standIn: "PERSON_1" },
        { value: "Marisol Etxeberria", standIn: "PERSON_2" },
        { value: "Dorothea Vanstone", standIn: "PERSON_3" },
      ],
    },
    { name: "invisible-over-image", how: "Invisible text (Tr 3) over a scanned image, pixels under the value blanked", bytes: scanFixture(), values: [{ value: "Bartholomew Nwosu", standIn: "PERSON_1" }, { value: "9 Kestrel Row, Bath", standIn: "ADDRESS_1" }], image: true },
    { name: "form-once", how: "Text inside a form XObject drawn once", bytes: formFixture(1), values: [{ value: "Rosalind Achebe", standIn: "PERSON_1" }] },
    {
      name: "form-twice",
      how: "Text inside a form XObject drawn twice, both places marked",
      bytes: formFixture(2),
      values: [
        { value: "Rosalind Achebe", standIn: "PERSON_1", nth: 0 },
        { value: "Rosalind Achebe", standIn: "PERSON_1", nth: 1 },
      ],
    },
    {
      name: "form-twice-one-marked",
      how: "Text inside a form XObject drawn twice, only the first place marked",
      bytes: formFixture(2),
      values: [{ value: "Rosalind Achebe", standIn: "PERSON_1", nth: 0 }],
    },
    {
      name: "line-wrap",
      how: "A value that ends one line and starts the next",
      bytes: build(`BT /F1 11 Tf 72 250 Td (The deed was witnessed by Wilhelmina) Tj 0 -15 Td (Castellanos at the office.) Tj ET\n`),
      values: [{ value: "Wilhelmina\nCastellanos", standIn: "PERSON_1" }],
    },
  ];
}
