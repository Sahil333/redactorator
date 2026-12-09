// Where the model's files are kept in the browser's private file system (docs/designs/model-stage.md,
// Technical Plan, section 11). The download worker writes these paths and the model worker reads
// them. Each marker is an empty file.
import type { ModelFile } from "./modelSpec";

// Never under `.redactorator/`, which moving the projects to another folder removes.
const folder = "models";

/** A stored piece of `file`, numbered from 0, in the folder its whole-file hash names. */
export const storedPath = (file: ModelFile, piece: number): string => `${folder}/${file.sha256}/${piece}`;

/** The marker that says every piece of `file` is stored. */
export const storedMarker = (file: ModelFile): string => `${folder}/${file.sha256}/stored`;

/** The marker of the user's agreement to the download. */
export const agreedMarker = `${folder}/agreed`;
