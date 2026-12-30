// What the engine core asks of its host, so the core never names a platform's API. The account's
// allowance, which the app implements, is in the public contract: AllowancePort, engine/api/facade.ts.
import type { ImageFormat, Pixels } from "../model/document";
import type { TextRuler } from "../model/textSheet";

/**
 * The one-writer lock on each project. It keeps out holders in the same lock domain only (in a
 * browser, one profile and site), and is not re-entrant.
 */
export interface LockPort {
  /** Holds the project's lock, or resolves to undefined when another holder has it. */
  acquire(projectId: string): Promise<LockHold | undefined>;
}

/** A held lock, let go on `release` or when its holder dies. */
export interface LockHold {
  release(): void;
}

/** Messages to and from one worker the host started. It carries them without reading them. */
export interface WorkerChannel {
  post(message: unknown, transfer?: ArrayBuffer[]): void;
  onMessage(listener: (data: unknown) => void): void;
  /** A message arrived that could not be read. */
  onMessageError(listener: () => void): void;
  /** The worker failed, or could not start. */
  onError(listener: () => void): void;
  terminate(): void;
}

/** An image file as the browser decoded it (docs/designs/ocr-and-images.md, T38). */
export interface DecodedImage {
  readonly frames: number;
  /** Absent when the file has more than one frame, or more than the pixels `decode` was given. */
  readonly pixels?: Pixels;
}

/** A ruler for a text document's sheet, once the host has loaded the app's font for the characters of `text`, which is what it measures (docs/designs/text-documents.md, section 4, "Widths"). */
export type LoadRuler = (text: string) => Promise<TextRuler>;

/** Decodes and encodes image files with the host's own codecs. */
export interface ImageCodec {
  /**
   * The first frame's pixels upright, by the file's orientation, in sRGB, opaque on white and
   * eight bits a channel, while the file has one frame and at most `mostPixels` pixels; and its
   * frame count. Undefined when the host can't decode it.
   */
  decode(bytes: Uint8Array, format: ImageFormat, mostPixels: number): Promise<DecodedImage | undefined>;
  /** Opaque pixels as a WebP file without loss. Rejects when the host can't write one. */
  encodeWebp(image: Pixels): Promise<Uint8Array<ArrayBuffer>>;
}
