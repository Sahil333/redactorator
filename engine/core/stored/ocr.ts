// The stored words of a project's documents, `<folder>/.redactorator/ocr/<documentId>/<page>.json`
// (docs/designs/ocr-and-images.md, T18), and the mark that an engine is being loaded for the
// project, `ocr/engine-loading.json` beside them. They sit beside the tag folders, as the table of
// stand-ins does: nothing remakes them but a reading, so a new build keeps them. Writes go through
// the Session's save queue (`../session/effects/save.ts`).
import type { Picture } from "../../model/document";
import { isPageIndex, type PageIndex } from "../../model/geometry";
import type { DocumentId } from "../../model/project";
import type { PageWord, Unplaced } from "../../ocr-protocol/messages";
import type { Store } from "../../storage/store";
import { loadingJson, ocrPageJson, parseLoading, parseOcrPage, withUnplaced, type Attempt, type OcrPage } from "../formats/ocr";
import { recordsIn } from "./projects";

const decoder = new TextDecoder();

const ocrFolder = (folder: string) => `${recordsIn(folder, "root")}/ocr`;

/** The folder of a document's stored words. */
export const ocrDocumentFolder = (folder: string, document: DocumentId) => `${ocrFolder(folder)}/${document}`;

/** The path of one page's stored words; pages are counted from 0. */
export const ocrPageFile = (folder: string, document: DocumentId, page: PageIndex) => `${ocrDocumentFolder(folder, document)}/${page}.json`;

/** The path of the mark that an engine is being loaded. */
export const loadingFile = (folder: string) => `${ocrFolder(folder)}/engine-loading.json`;

/** What the save queue writes for a page's stored words, and for the loading mark. */
export const pageContent = (page: OcrPage): string => ocrPageJson(page);
export const loadingContent = (attempt: Attempt): string => loadingJson(attempt);

/** The stored words of each of `pages` that has a file this build can read, by page. */
export async function readOcrPages(store: Store, folder: string, document: DocumentId, pages: readonly PageIndex[]): Promise<Map<PageIndex, OcrPage>> {
  const read = await Promise.all(
    pages.map(async (page) => {
      const file = await store.read(ocrPageFile(folder, document, page));
      return [page, file === undefined ? undefined : parseOcrPage(decoder.decode(file))] as const;
    }),
  );
  return new Map(read.flatMap(([page, stored]) => (stored === undefined ? [] : [[page, stored] as const])));
}

/** The attempt the loading mark records, or undefined when there is none, or none this build can read. */
export async function readLoading(store: Store, folder: string): Promise<Attempt | undefined> {
  const file = await store.read(loadingFile(folder));
  return file === undefined ? undefined : parseLoading(decoder.decode(file));
}

/** The pages of a document that have pictures to read. */
export const pagesWithPictures = (pictures: readonly (readonly Picture[])[]): PageIndex[] =>
  pictures.flatMap((list, page) => (list.length > 0 && isPageIndex(page) ? [page] : []));

/** Each of `pages` pages' words to write into the layer: those of a page that was read, without the note of which the layer left out last time. */
export const layerWords = (stored: ReadonlyMap<PageIndex, OcrPage>, pages: number): PageWord[][] =>
  Array.from({ length: pages }, (_, page) => {
    const read = isPageIndex(page) ? stored.get(page) : undefined;
    return read?.outcome === "read" ? read.words.map(({ text, quad, line, score }) => ({ text, quad, line, score })) : [];
  });

/**
 * The writes that record in each page's stored words which words the layer left out (T24): one for
 * each page that changes, which `stored` takes too.
 */
export function unplacedWrites(folder: string, document: DocumentId, stored: Map<PageIndex, OcrPage>, unplaced: readonly Unplaced[]): [string, string][] {
  const writes: [string, string][] = [];
  for (const [page, words] of stored) {
    const marked = withUnplaced(words, new Set(unplaced.filter((each) => each.page === page).map(({ word }) => word)));
    if (marked === words) continue;
    stored.set(page, marked);
    writes.push([ocrPageFile(folder, document, page), pageContent(marked)]);
  }
  return writes;
}

/** The writes that record each read page of `pages` as `layer-failed`, its words kept (T24). */
export const layerFailedWrites = (folder: string, document: DocumentId, stored: ReadonlyMap<PageIndex, OcrPage>, pages: readonly PageIndex[]): [string, string][] =>
  pages.flatMap((page) => {
    const was = stored.get(page);
    return was?.outcome === "read" ? [[ocrPageFile(folder, document, page), pageContent({ ...was, outcome: { failed: "layer-failed" } })] satisfies [string, string]] : [];
  });

/** A document's pages with pictures that OCR gave no words, and whether that is every one of them. */
export interface PagesNotRead {
  readonly pages: readonly PageIndex[];
  readonly all: boolean;
}

/** The pages of `withPictures` OCR gave no words, and whether that is every one of them. */
export function unreadOf(pages: ReadonlyMap<PageIndex, OcrPage>, withPictures: readonly PageIndex[]): PagesNotRead {
  const failed = withPictures.filter((page) => {
    const outcome = pages.get(page)?.outcome;
    return typeof outcome === "object" && "failed" in outcome;
  });
  return { pages: failed, all: failed.length > 0 && failed.length === withPictures.length };
}
