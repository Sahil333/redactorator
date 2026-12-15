import * as mupdf from "mupdf";
import { describe, expect, test } from "vitest";
import type { Picture } from "../model/document";
import { isPageIndex, type Matrix, type PageIndex } from "../model/geometry";
import { drawnPictures } from "../pdf/images";
import type { EnginePixels } from "./ocrEngine";
import { MAX_SIDE } from "./limits";
import { decodePictures, readToPage, scaleFor, turnOf, wordsOnPage } from "./pictures";

const pageAt = (index: number): PageIndex => {
  if (!isPageIndex(index)) throw new Error("No page");
  return index;
};

/** An RGB picture, `width` by `height`, white but for its first pixel, which is red. */
function picture(width: number, height: number): mupdf.Image {
  const pixmap = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, width, height], false);
  pixmap.clear(255);
  const samples = pixmap.getPixels();
  samples[1] = 0;
  samples[2] = 0;
  return new mupdf.Image(pixmap);
}

/** A document whose pages each draw the pictures given, by the matrices given in PDF user space; each picture is one object, however often drawn. */
function documentOf(pages: readonly (readonly { readonly image: number; readonly cm: Matrix }[])[], images: readonly mupdf.Image[]): mupdf.PDFDocument {
  const document = new mupdf.PDFDocument();
  const refs = images.map((image) => document.addImage(image));
  for (const drawn of pages) {
    const resources = document.newDictionary();
    const xobjects = document.newDictionary();
    resources.put("XObject", xobjects);
    drawn.forEach(({ image }) => xobjects.put(`Im${image}`, refs[image]));
    const content = drawn.map(({ image, cm }) => `q ${cm.join(" ")} cm /Im${image} Do Q`).join("\n");
    document.insertPage(-1, document.addPage([0, 0, 612, 792], 0, resources, content));
  }
  return new mupdf.PDFDocument(document.saveToBuffer("compress").asUint8Array().slice());
}

function listed(document: mupdf.PDFDocument, index: number): Picture[] {
  const page = document.loadPage(index);
  try {
    return drawnPictures(page, pageAt(index));
  } finally {
    page.destroy();
  }
}

function decoded(document: mupdf.PDFDocument, index: number): ReturnType<typeof decodePictures> {
  const pictures = listed(document, index);
  const page = document.loadPage(index);
  try {
    return decodePictures(page, pictures, new Set(pictures.keys()));
  } finally {
    page.destroy();
  }
}

const apply = ([a, b, c, d, e, f]: Matrix, [x, y]: readonly [number, number]) => [a * x + c * y + e, b * x + d * y + f] as const;

/** Where the red pixel is in the pixels read. */
function redAt({ width, rgba }: EnginePixels): [number, number] {
  for (let at = 0; at < rgba.length; at += 4) if (rgba[at + 1] === 0) return [(at / 4) % width, Math.floor(at / 4 / width)];
  throw new Error("No red pixel");
}

describe("which pictures are read (T9)", () => {
  test("lists a picture drawn at least 18 points high and wide, and at least 32 pixels on its shorter side", () => {
    const [small, big] = [picture(31, 40), picture(32, 40)];
    const document = documentOf(
      [
        [{ image: 0, cm: [100, 0, 0, 100, 50, 50] }],
        [{ image: 1, cm: [100, 0, 0, 100, 50, 50] }],
        [{ image: 1, cm: [17.9, 0, 0, 100, 50, 50] }],
        [{ image: 1, cm: [100, 0, 0, 17.9, 50, 50] }],
        [{ image: 1, cm: [18, 0, 0, 18, 50, 50] }],
      ],
      [small, big],
    );
    expect([0, 1, 2, 3, 4].map((index) => listed(document, index).length)).toEqual([0, 1, 0, 0, 1]);
    document.destroy();
  });

  test("keys a picture drawn on two pages the same, and two pictures apart", () => {
    const document = documentOf(
      [
        [
          { image: 0, cm: [100, 0, 0, 100, 50, 50] },
          { image: 1, cm: [100, 0, 0, 100, 300, 50] },
        ],
        [{ image: 0, cm: [200, 0, 0, 200, 50, 400] }],
      ],
      [picture(40, 40), picture(50, 40)],
    );
    const [first, second] = listed(document, 0);
    const [again] = listed(document, 1);
    expect(first?.key).toBe(again?.key);
    expect(first?.key).not.toBe(second?.key);
    document.destroy();
  });
});

describe("turning and scaling a picture to read (T10, T42)", () => {
  // In PDF user space, y grows up: these draw a 60 by 40 picture upright, turned a quarter each
  // way and half way round, and mirrored.
  const placements: readonly [string, Matrix][] = [
    ["upright", [120, 0, 0, 80, 100, 100]],
    ["a quarter turn clockwise", [0, -120, 80, 0, 100, 400]],
    ["half way round", [-120, 0, 0, -80, 400, 400]],
    ["a quarter turn anticlockwise", [0, 120, -80, 0, 400, 100]],
    ["mirrored", [-120, 0, 0, 80, 400, 100]],
    ["mirrored and turned a quarter", [0, 120, 80, 0, 100, 100]],
  ];

  test.each(placements)("reads a picture drawn %s upright, its words going back to where the page draws them", (_, cm) => {
    const document = documentOf([[{ image: 0, cm }]], [picture(60, 40)]);
    const [listedPicture] = listed(document, 0);
    const pixels = decoded(document, 0).get(0);
    if (listedPicture === undefined || pixels === undefined || typeof pixels === "string") throw new Error("Not read");
    const turn = turnOf(listedPicture.place);
    const toPage = readToPage(listedPicture, turn);
    // Read upright: across the read picture is rightwards on the page, and down it is downwards.
    expect(toPage[0]).toBeGreaterThan(0);
    expect(toPage[3]).toBeGreaterThan(0);
    expect(Math.abs(toPage[1]) + Math.abs(toPage[2])).toBeLessThan(1e-9);
    // The red pixel read goes back to where the page draws the picture's first pixel.
    const [x, y] = redAt(pixels);
    const onPage = apply(toPage, [x + 0.5, y + 0.5]);
    const drawn = apply(listedPicture.place, [0.5 / 60, 0.5 / 40]);
    expect(onPage[0]).toBeCloseTo(drawn[0], 6);
    expect(onPage[1]).toBeCloseTo(drawn[1], 6);
    expect([pixels.width, pixels.height]).toEqual(turn.quarters % 2 === 0 ? [60, 40] : [40, 60]);
    document.destroy();
  });

  test("scales a picture with a side over 3,300 pixels down to it, and its words back up", () => {
    const document = documentOf([[{ image: 0, cm: [600, 0, 0, 30, 6, 100] }]], [picture(4400, 220)]);
    const [listedPicture] = listed(document, 0);
    const pixels = decoded(document, 0).get(0);
    if (listedPicture === undefined || pixels === undefined || typeof pixels === "string") throw new Error("Not read");
    expect([pixels.width, pixels.height]).toEqual([MAX_SIDE, 165]);
    expect(scaleFor(4400, 220)).toBeCloseTo(0.75, 9);
    const [word] = wordsOnPage(
      [
        {
          text: "Wide",
          quad: [
            [330, 33],
            [660, 33],
            [660, 66],
            [330, 66],
          ],
          line: 3,
          score: 0.8,
        },
      ],
      readToPage(listedPicture, turnOf(listedPicture.place)),
      2,
    );
    // 330 read pixels are 440 of the picture's own, and the picture is 600 points for 4,400 pixels.
    expect(word?.quad[0][0]).toBeCloseTo(6 + 60, 6);
    expect(word?.line).toBe(5);
    document.destroy();
  });

  test("does not decode a picture of more than 40 million pixels", () => {
    // Its samples are never read, so the stream can be short.
    const document = new mupdf.PDFDocument();
    const image = document.addRawStream("", { Type: "XObject", Subtype: "Image", Width: 8000, Height: 5001, ColorSpace: "DeviceGray", BitsPerComponent: 1 });
    const resources = document.newDictionary();
    resources.put("XObject", document.newDictionary());
    resources.get("XObject").put("Im0", image);
    document.insertPage(-1, document.addPage([0, 0, 612, 792], 0, resources, "q 600 0 0 400 6 6 cm /Im0 Do Q"));
    expect(decoded(document, 0).get(0)).toBe("picture-too-large");
    document.destroy();
  });

  test("calls a listed picture the page no longer draws as listed unreadable", () => {
    const document = documentOf([[{ image: 0, cm: [100, 0, 0, 100, 50, 50] }]], [picture(40, 40)]);
    const [first] = listed(document, 0);
    if (first === undefined) throw new Error("Not listed");
    const page = document.loadPage(0);
    expect(decodePictures(page, [{ ...first, width: 41 }], new Set([0])).get(0)).toBe("picture-unreadable");
    expect(decodePictures(page, [first, first], new Set([1])).get(1)).toBe("picture-unreadable");
    page.destroy();
    document.destroy();
  });
});
