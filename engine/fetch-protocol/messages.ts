// The messages between the engine core and the download worker, and the list of the model's
// pieces that worker downloads (docs/designs/model-stage.md, Technical Plan, section 11, and
// Detailed Implementation Plan, P3). This zone imports nothing, so no message can hold a type of a
// page, a finding or a setting: each carries a request's name, counts, a code or an HTTP status.

/** Why a download, a check or a removal failed. */
export const fetchErrorCodes = ["fetch-failed", "hash-mismatch", "storage-full", "storage-failed"] as const;

export type FetchErrorCode = (typeof fetchErrorCodes)[number];

export type FetchRequest =
  /** Whether every piece is stored, and whether the user has agreed. Creates nothing in storage. */
  | { readonly type: "status" }
  /** Records the user's agreement to the download. */
  | { readonly type: "agree" }
  /** Fetches, checks and stores each piece not stored yet. */
  | { readonly type: "download" }
  /** Hashes every stored piece, and deletes each one missing or wrong with its file's marker. */
  | { readonly type: "check" }
  /** Deletes every stored piece and marker, the agreement included. */
  | { readonly type: "remove" };

/** Of a download that failed: the bytes of the pieces stored, which the next download does not fetch again, of all. */
export interface KeptBytes {
  readonly done: number;
  readonly of: number;
}

export type FetchReply =
  /** `bytesInAll`: the size of every piece together. */
  | { readonly type: "status"; readonly stored: boolean; readonly agreed: boolean; readonly bytesInAll: number }
  /** After each piece is stored: `done`, the bytes stored. */
  | { readonly type: "progress"; readonly done: number; readonly of: number }
  /** While a piece arrives, at most four times a second: `done`, the bytes stored with those of the piece received so far. */
  | { readonly type: "receiving"; readonly done: number; readonly of: number }
  | { readonly type: "ready" }
  /** `removed`: the pieces found missing or wrong, now deleted. */
  | { readonly type: "checked"; readonly removed: number }
  | { readonly type: "removed" }
  /**
   * `status`: the HTTP status of a fetch that had one. `kept`: of a download, what it kept.
   */
  | { readonly type: "failed"; readonly code: FetchErrorCode; readonly status?: number; readonly kept?: KeptBytes };

/** A piece as `model-files.json` lists it: the address it is fetched from, and the path it is stored at. */
export interface ListedPiece {
  readonly address: string;
  readonly size: number;
  readonly sha256: string;
  readonly path: string;
}

/**
 * `model-files.json`: what the download worker knows of the model, made by the build from the spec
 * (`engine/model/modelSpec.ts`). Every stored path is under `folder`.
 */
export interface ModelFiles {
  /** How long a piece may receive nothing before the download fails. */
  readonly stallSeconds: number;
  readonly folder: string;
  /** The empty file that records the user's agreement. */
  readonly agreed: string;
  /** Each file of the model: the empty file that says all its pieces are stored, and its pieces in order. */
  readonly files: readonly { readonly marker: string; readonly pieces: readonly ListedPiece[] }[];
}
