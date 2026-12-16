import type { ImageCodec } from "../core/ports";
import { imageFiles, type ImageFormat, type Pixels } from "../model/document";

/** How many frames the file holds, as the browser's image decoder counts them; undefined when it can't read it. */
async function framesOf(bytes: Uint8Array<ArrayBuffer>, format: ImageFormat): Promise<number | undefined> {
  const decoder = new ImageDecoder({ data: bytes, type: imageFiles[format].type });
  try {
    // The tracks are known once the header is read, and an animation's count once the whole file is.
    await decoder.tracks.ready;
    await decoder.completed;
    return decoder.tracks.selectedTrack?.frameCount;
  } catch {
    return undefined;
  } finally {
    decoder.close();
  }
}

/** The bitmap's pixels drawn on white in an sRGB canvas, eight bits a channel: colour profiles converted, transparency flattened. */
function opaquePixels(bitmap: ImageBitmap): Pixels {
  const { width, height } = bitmap;
  const context = new OffscreenCanvas(width, height).getContext("2d", { colorSpace: "srgb", willReadFrequently: true });
  if (context === null) throw new Error("No canvas to draw the picture on");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0);
  const { data } = context.getImageData(0, 0, width, height, { colorSpace: "srgb" });
  return { width, height, rgba: data };
}

/**
 * The browser's codecs (docs/designs/ocr-and-images.md, T38, T39). Decoding applies the file's
 * orientation and converts its colours to sRGB by its profile; its frames are counted by the
 * image decoder. WebP is written without loss through a canvas.
 */
export const browserImageCodec: ImageCodec = {
  async decode(bytes, format, mostPixels) {
    const data = bytes.slice();
    const frames = await framesOf(data, format);
    if (frames === undefined) return undefined;
    let bitmap: ImageBitmap;
    try {
      bitmap = await createImageBitmap(new Blob([data], { type: imageFiles[format].type }), { imageOrientation: "from-image", colorSpaceConversion: "default" });
    } catch {
      return undefined;
    }
    try {
      const { width, height } = bitmap;
      if (frames !== 1 || width * height > mostPixels) return { width, height, frames };
      return { width, height, frames, pixels: opaquePixels(bitmap) };
    } finally {
      bitmap.close();
    }
  },
  async encodeWebp({ width, height, rgba }) {
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d", { colorSpace: "srgb" });
    if (context === null) throw new Error("No canvas to draw the picture on");
    context.putImageData(new ImageData(rgba, width, height, { colorSpace: "srgb" }), 0, 0);
    // At quality 1 Chrome writes WebP without loss; a browser that can't write WebP gives a PNG.
    const blob = await canvas.convertToBlob({ type: imageFiles.webp.type, quality: 1 });
    if (blob.type !== imageFiles.webp.type) throw new Error("This browser can't write WebP");
    return new Uint8Array(await blob.arrayBuffer());
  },
};
