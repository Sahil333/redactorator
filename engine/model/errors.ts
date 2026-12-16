/**
 * Why the PDF reader could not open, prepare or read a document, or draw one of its pages; and why an
 * image file was refused once the browser decoded it (docs/designs/ocr-and-images.md, T38).
 */
export const readerErrorCodes = ["open-failed", "encrypted", "text-failed", "render-failed", "unsupported-form", "prepare-failed", "image-too-large", "image-frames"] as const;

export type ReaderErrorCode = (typeof readerErrorCodes)[number];

/** Why the PDF writer could not write a cleaned file, or the cleaned file failed its check. */
export const writerErrorCodes = ["apply-failed", "check-failed", "mark-lost", "extra-text-removed", "text-moved", "partly-covered-drawing", "drawing-under-value", "stand-in-missing"] as const;

export type WriterErrorCode = (typeof writerErrorCodes)[number];

/** Why an AI's PDF could not be restored: it could not be written, or failed its check twice. */
export const restoreErrorCodes = ["restore-failed"] as const;

export type RestoreErrorCode = (typeof restoreErrorCodes)[number];

/** Why a model stage ended as failed (docs/designs/model-stage.md, Technical Plan, section 5). */
export const modelStageErrorCodes = ["model-missing", "model-damaged", "runtime-failed", "self-test-failed", "inference-failed"] as const;

export type ModelStageErrorCode = (typeof modelStageErrorCodes)[number];

/** Why a run of Auto mode ended as failed. */
export const detectionErrorCodes = ["detector-not-started", "recognizer-failed", "detector-failed", ...modelStageErrorCodes] as const;

export type DetectionErrorCode = (typeof detectionErrorCodes)[number];

/** Why the model's download failed (docs/designs/model-stage.md, Technical Plan, section 11). */
const downloadErrorCodes = ["fetch-failed", "hash-mismatch", "storage-full", "storage-failed"] as const;

export type DownloadErrorCode = (typeof downloadErrorCodes)[number];

/** Why OCR gave a page no words (docs/designs/ocr-and-images.md, "Shapes decided here"). */
export const ocrPageErrorCodes = ["picture-unreadable", "picture-too-large", "engine-error", "interrupted", "layer-failed"] as const;

export type OcrPageErrorCode = (typeof ocrPageErrorCodes)[number];

/** Why the OCR engine could not be used: it is not there, it did not load, or it failed its self-test. */
export const ocrEngineErrorCodes = ["engine-missing", "engine-load", "self-test"] as const;

export type OcrEngineErrorCode = (typeof ocrEngineErrorCodes)[number];

/** Why the reading queue stopped: the engine could not be used, or what was read could not be saved. */
const ocrStopCodes = [...ocrEngineErrorCodes, "save-failed"] as const;

export type OcrStopCode = (typeof ocrStopCodes)[number];
