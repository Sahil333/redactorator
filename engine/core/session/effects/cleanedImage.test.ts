// The check on an image file's final bytes (docs/designs/ocr-and-images.md, T39, author, 16 December
// 2026). Unit-tested at the owner's ask: a browser test can't make MuPDF's JPEG writer leave a
// blanked region's pixels as they were, so it can't show the finding. A file that fails it is given
// out with a `check-failed` finding, and refused as before with that rule set to "refuse"
// (docs/designs/warn-never-refuse.md).
import { describe, expect, it } from "vitest";
import { checkRules } from "../../../model/check";
import type { Pixels } from "../../../model/document";
import type { ClientError } from "../../pdf-client/errors";
import type { PdfClient } from "../../pdf-client/client";
import type { ImageCodec } from "../../ports";
import { cleanedImage } from "./cleanedImage";

type Rules = Parameters<typeof cleanedImage>[3];
const refusingIt: Rules = { ...checkRules, "check-failed": "refuse" };
const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff]);
const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
const given = (bytes: Uint8Array) => ({ ok: true, value: { bytes, findings: [] } });
const warned = (bytes: Uint8Array) => ({ ok: true, value: { bytes, findings: [{ code: "check-failed" }] } });
const refused = { ok: false, error: { code: "check-failed" } };

const SIZE = 8;
const PAPER = [236, 230, 214];
const INK = [0, 0, 255];
const WHITE = [255, 255, 255];

/** An 8 by 8 picture of paper, with `colour` over the pixels `inBox` names. */
function picture(inBox: (x: number, y: number) => boolean, colour: readonly number[]): Pixels {
  const rgba = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) rgba.set([...(inBox(x, y) ? colour : PAPER), 255], (y * SIZE + x) * 4);
  }
  return { width: SIZE, height: SIZE, rgba };
}

/** Every channel of every pixel moved by `by`, as a JPEG's own error moves them. */
const shifted = ({ width, height, rgba }: Pixels, by: number): Pixels => ({ width, height, rgba: rgba.map((level) => Math.min(255, level + by)) });

// A value in the middle, which the cleaned page blanks white.
const value = (x: number, y: number) => x >= 2 && x < 6 && y >= 3 && y < 5;
const before = picture(value, INK);
const cleaned = picture(value, WHITE);

/** The check run on a PNG the PDF worker wrote from the cleaned page, which the host decodes as `final`. */
function checkPng(final: Pixels, rules: Rules = checkRules) {
  const bytes = pngBytes;
  const nothing = (): Promise<ClientError> => Promise.resolve({ code: "apply-failed" });
  const client: Pick<PdfClient, "encode" | "cutProfile"> = { encode: () => Promise.resolve({ image: cleaned, bytes }), cutProfile: nothing };
  const codec: ImageCodec = { decode: () => Promise.resolve({ frames: 1, pixels: final }), encodeWebp: () => Promise.reject(new Error("not asked")) };
  return cleanedImage("png", client, codec, rules);
}

/** The check run on a JPEG the PDF worker wrote from the cleaned page `drawn`, which the host decodes as `final`. */
function checkJpeg(final: Pixels, drawn = cleaned, rules: Rules = checkRules) {
  const bytes = jpegBytes;
  const nothing = (): Promise<ClientError> => Promise.resolve({ code: "apply-failed" });
  const client: Pick<PdfClient, "encode" | "cutProfile"> = { encode: () => Promise.resolve({ image: drawn, bytes, before }), cutProfile: nothing };
  const codec: ImageCodec = { decode: () => Promise.resolve({ frames: 1, pixels: final }), encodeWebp: () => Promise.reject(new Error("not asked")) };
  return cleanedImage("jpeg", client, codec, rules);
}

describe("an image file's cleaned JPEG, decoded again", () => {
  it("is kept when every pixel the cleaning changed stays changed, though the JPEG moved every pixel a little", async () => {
    expect(await checkJpeg(shifted(cleaned, 10))).toEqual(given(jpegBytes));
  });

  it("is given out with a finding when part of a blanked region still holds the original pixels, and refused with that rule set to refuse", async () => {
    // The value's last column is as it was before the cleaning.
    const final = picture((x, y) => value(x, y) && x < 5, WHITE);
    for (const y of [3, 4]) final.rgba.set([...INK, 255], (y * SIZE + 5) * 4);
    expect(await checkJpeg(final)).toEqual(warned(jpegBytes));
    expect(await checkJpeg(final, cleaned, refusingIt)).toEqual(refused);
  });

  it("is kept when a pixel the cleaning changed by no more than the JPEG writer's noise is put back, as at a box's anti-aliased edge", async () => {
    // The corner pixel, paper, is moved 16 levels by the cleaning, and the JPEG puts it back.
    const edge = picture(value, WHITE);
    edge.rgba.set([...PAPER.slice(0, 2), 230, 255], 0);
    expect(await checkJpeg(cleaned, edge)).toEqual(given(jpegBytes));
  });

  it("is given out with a finding when it decodes at another size, and refused with that rule set to refuse", async () => {
    const smaller = { width: SIZE, height: SIZE - 1, rgba: new Uint8ClampedArray(SIZE * (SIZE - 1) * 4) };
    expect(await checkJpeg(smaller)).toEqual(warned(jpegBytes));
    expect(await checkJpeg(smaller, cleaned, refusingIt)).toEqual(refused);
  });
});

describe("an image file's cleaned PNG, decoded again", () => {
  it("is kept when it shows the checked page pixel for pixel", async () => {
    expect(await checkPng(picture(value, WHITE))).toEqual(given(pngBytes));
  });

  it("is given out with a finding when one pixel differs, as a file written without loss must not, and refused with that rule set to refuse", async () => {
    const final = picture(value, WHITE);
    final.rgba[0] = (final.rgba[0] ?? 0) - 1;
    expect(await checkPng(final)).toEqual(warned(pngBytes));
    expect(await checkPng(final, refusingIt)).toEqual(refused);
  });
});
