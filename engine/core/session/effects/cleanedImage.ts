// An image file's cleaned file (docs/designs/ocr-and-images.md, T39): the cleaned PDF's one page
// drawn at one pixel a point and written in the file's own format, then decoded again by the host
// and checked, so a file whose pixels are not what the checked page shows is never given out
// without a word (docs/designs/warn-never-refuse.md).
import type { Result } from "../../../api/errors";
import { refusing, type CheckCode, type CheckFinding } from "../../../model/check";
import type { ImageFormat, Pixels } from "../../../model/document";
import type { PdfClient } from "../../pdf-client/client";
import type { ImageCodec } from "../../ports";

const sameSize = (a: Pixels, b: Pixels) => a.width === b.width && a.height === b.height;

/** Whether `final`, the written file as the host decodes it, shows `drawn`, the checked page, pixel for pixel. */
function sameImage(drawn: Pixels, final: Pixels): boolean {
  if (!sameSize(drawn, final)) return false;
  for (let at = 0; at < drawn.rgba.length; at++) if (final.rgba[at] !== drawn.rgba[at]) return false;
  return true;
}

/** How far the pixel at `at` (its first byte) moved from `from` to `to`: the largest of its colour channels' changes. */
function moved(from: Pixels, to: Pixels, at: number): number {
  let largest = 0;
  for (let channel = at; channel < at + 3; channel++) largest = Math.max(largest, Math.abs((to.rgba[channel] ?? 0) - (from.rgba[channel] ?? 0)));
  return largest;
}

// The most MuPDF's JPEG writer moved a pixel on slice S8's fixtures, read back by Chrome: a change
// no larger is within the writer's own noise, as the outside checker's `outside` for JPEG says.
const JPEG_NOISE = 21;

/**
 * Whether `final`, a lossy file as the host decodes it, keeps what the checked page `drawn`
 * changed in the working copy `before`: each pixel the page changed by more than the JPEG
 * writer's noise moved from `before` by at least half as far, in its largest channel, as the
 * outside checker counts ink removed. Pixels the page did not change are not judged (T39,
 * author, 16 December 2026), nor those it changed by no more than the noise, such as the
 * anti-aliased edge of a box, which the writer may put back.
 */
function keepsChanges(before: Pixels, drawn: Pixels, final: Pixels): boolean {
  if (!sameSize(drawn, final) || !sameSize(drawn, before)) return false;
  for (let at = 0; at < drawn.rgba.length; at += 4) {
    const change = moved(before, drawn, at);
    if (change > JPEG_NOISE && 2 * moved(before, final, at) < change) return false;
  }
  return true;
}

/**
 * The open document's cleaned file, which `apply` wrote and checked as a PDF, as a file of
 * `format`: PNG and JPEG written by the PDF worker, WebP by the host without loss and with the
 * colour profile its encoder adds cut by the PDF worker. The file is decoded again and must show
 * the page as checked: a PNG or a WebP every pixel of it, a JPEG every change the cleaning made
 * (`keepsChanges`). A failure there is a `check-failed` finding of the whole file, which `rules`
 * says gives the file out with it or refuses it.
 */
export async function cleanedImage(
  format: ImageFormat,
  client: Pick<PdfClient, "encode" | "cutProfile">,
  codec: ImageCodec,
  rules: Readonly<Record<CheckCode, "warn" | "refuse">>,
): Promise<Result<{ readonly bytes: Uint8Array<ArrayBuffer>; readonly findings: readonly CheckFinding[] }>> {
  const encoded = await client.encode(format);
  if ("code" in encoded) return { ok: false, error: encoded };
  let bytes = encoded.bytes;
  if (bytes === undefined) {
    let written: Uint8Array<ArrayBuffer>;
    try {
      written = await codec.encodeWebp(encoded.image);
    } catch {
      return { ok: false, error: { code: "apply-failed" } };
    }
    const cut = await client.cutProfile(written);
    if ("code" in cut) return { ok: false, error: cut };
    bytes = cut;
  }
  const final = await codec.decode(bytes, format, Number.POSITIVE_INFINITY);
  const pixels = final?.frames === 1 ? final.pixels : undefined;
  const kept = pixels !== undefined && (encoded.before === undefined ? sameImage(encoded.image, pixels) : keepsChanges(encoded.before, encoded.image, pixels));
  const findings: CheckFinding[] = kept ? [] : [{ code: "check-failed" }];
  const refused = refusing(findings, rules);
  return refused === undefined ? { ok: true, value: { bytes, findings } } : { ok: false, error: { code: refused.code } };
}
