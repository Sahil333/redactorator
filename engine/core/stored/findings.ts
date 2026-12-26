// A document's findings files in a reader folder: the hits of its open findings review, that
// review's state, and the record of its last run (docs/designs/auto-mode.md, Technical Plan,
// section 5); and the same three of its model stage (docs/designs/model-stage.md, Technical
// Plan, section 8). Their positions belong to the reader that made them, so they live in its folder.
import type { RunRecord } from "../../model/detection";
import type { DocumentId } from "../../model/project";
import type { Store } from "../../storage/store";
import { parseHits, parseRun, parseState, type FindingsState, type StoredHits } from "../formats/findings";

const decoder = new TextDecoder();

/**
 * The folder of format 4's findings files in a reader folder, under names of their own so no
 * earlier release touches them; and that of format 3's, which earlier releases write and this
 * build only reads, to take them over (docs/designs/phased-workbench.md, section 10).
 */
const FINDINGS_FOLDER = "findings-4";
const OLD_FINDINGS_FOLDER = "findings";

/** Which findings files: format 4's, which this build writes, or format 3's. */
export type FindingsFormat = "4" | "3";

const folderOf = (format: FindingsFormat) => (format === "4" ? FINDINGS_FOLDER : OLD_FINDINGS_FOLDER);

/** The paths of `document`'s findings files in `readerFolder`, a project's `.localguard/<reader tag>`. */
export function findingsFiles(readerFolder: string, document: DocumentId, format: FindingsFormat = "4") {
  const at = `${readerFolder}/${folderOf(format)}/${document}`;
  return { hits: `${at}.hits.json`, state: `${at}.state.json`, run: `${at}.run.json` } as const;
}

/** The paths of `document`'s model stage files in `readerFolder`: its hits, its review's state and its run record. */
export function modelFindingsFiles(readerFolder: string, document: DocumentId, format: FindingsFormat = "4") {
  const at = `${readerFolder}/${folderOf(format)}/${document}.model`;
  return { hits: `${at}.hits.json`, state: `${at}.state.json`, run: `${at}.run.json` } as const;
}

/** Every findings file of `document` in `readerFolder`, of both stages, in `format`. */
export const everyFindingsFile = (readerFolder: string, document: DocumentId, format: FindingsFormat = "4"): string[] => [
  ...Object.values(findingsFiles(readerFolder, document, format)),
  ...Object.values(modelFindingsFiles(readerFolder, document, format)),
];

/**
 * A document's findings files as this build reads them; each is undefined when it is missing, or this
 * build can't read it. `isUnreadable`: a review is stored whose hits, or whose ticks, can't be read,
 * so it is not opened: its unticked values would come back ticked.
 */
export interface StoredFindings {
  readonly isUnreadable: boolean;
  readonly hits: StoredHits | undefined;
  readonly state: FindingsState | undefined;
  readonly record: RunRecord | undefined;
}

/** The file at `path` parsed, or undefined when it is missing, can't be read, or doesn't parse. Such a file is left alone. */
export async function readParsed<T>(store: Store, path: string, parse: (text: string) => T | undefined): Promise<T | undefined> {
  try {
    const file = await store.read(path);
    return file === undefined ? undefined : parse(decoder.decode(file));
  } catch {
    return undefined;
  }
}

/** A stored file parsed: undefined when it is missing, "unreadable" when it is there and can't be read or doesn't parse. */
type Stored<T> = T | "unreadable" | undefined;

async function readStored<T>(store: Store, path: string, parse: (text: string) => T | undefined): Promise<Stored<T>> {
  try {
    const file = await store.read(path);
    return file === undefined ? undefined : (parse(decoder.decode(file)) ?? "unreadable");
  } catch {
    return "unreadable";
  }
}

/** The review of one stage's `files`: its hits as `parse` reads them, and its state. */
export async function readReview<T extends object>(
  store: Store,
  files: { readonly hits: string; readonly state: string },
  parse: (text: string) => T | undefined,
): Promise<{ readonly hits: T | undefined; readonly state: FindingsState | undefined; readonly isUnreadable: boolean }> {
  const [hits, state] = await Promise.all([readStored(store, files.hits, parse), readStored(store, files.state, parseState)]);
  const isDropped = typeof state === "object" && state.kind === "dropped";
  const isUnreadable = (hits === "unreadable" && !isDropped) || (hits !== undefined && state === "unreadable");
  return { hits: hits === "unreadable" ? undefined : hits, state: state === "unreadable" ? undefined : state, isUnreadable };
}

export async function readFindings(store: Store, readerFolder: string, document: DocumentId): Promise<StoredFindings> {
  const files = findingsFiles(readerFolder, document);
  const [review, record] = await Promise.all([readReview(store, files, parseHits), readParsed(store, files.run, parseRun)]);
  return { ...review, record };
}
