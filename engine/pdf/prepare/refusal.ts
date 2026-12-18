// Where preparation refused a file, for whoever reads the engine's answer, such as the engine on the
// command line (owner, 19 December 2026): the step, and the page where one page refused it. It holds
// nothing from the file itself; the app shows the code alone.
import type { PageIndex } from "../../model/geometry";

/** The steps of `prepareDocument`, by what each does (README.md, Interface). */
export type PrepareStep = "open" | "annotations" | "content" | "outside" | "foreign-layer" | "allowlist" | "save" | "check" | "structure" | "reading";

export interface PrepareRefusal {
  readonly step: PrepareStep;
  readonly page?: PageIndex;
}

/** A failure on one page, thrown so that the refusal names the page. */
export class PageFailed extends Error {
  constructor(
    readonly page: PageIndex,
    options: ErrorOptions,
  ) {
    super("A page could not be prepared", options);
  }
}
