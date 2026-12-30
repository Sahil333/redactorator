// What spreading searches: each document's reading (its pages' text and images) as this build
// stored it in the tag folder, and where the PDF worker finds values in the text.
import type { Result } from "../../../api/errors";
import type { PageText, PlacedImage, Reading, RemovalKind } from "../../../model/document";
import { onlyInSecond, secondReading } from "../../../model/pageText";
import type { DocumentId, ProjectDocument } from "../../../model/project";
import type { TextPlace } from "../../../model/spread";
import { READER_TAG } from "../../../pdf-protocol/messages";
import type { Store } from "../../../storage/store";
import type { StoredTexts } from "../../formats/project";
import type { PdfClient } from "../../pdf-client/client";
import { findOriginal, readImages, readTexts } from "../../stored/projects";

/** A document's reading could not be had, or the engine could not search it, so nothing spread. */
class ReadingUnavailable extends Error {}

/** Where a project's documents are kept, and what the Session knows of them. */
export interface ReadingSource {
  readonly store: Store;
  readonly folder: string;
  /** Whether the document could not be prepared again: it is never opened or exported, so nothing in it needs hiding. */
  failed(document: DocumentId): boolean;
  /** A document's reading is missing or damaged: the documents are prepared again. */
  unavailable(): void;
}

/**
 * A document's reading from the tag folder, or undefined when it can't be opened or cleaned, as
 * when its original is gone. A missing or damaged reading starts the update and throws; it is
 * never read again here.
 */
async function readingOf(source: ReadingSource, document: ProjectDocument): Promise<Reading | undefined> {
  const { store, folder } = source;
  if (source.failed(document.id)) return undefined;
  const [texts, images] = await Promise.all([readTexts(store, folder, READER_TAG, document), readImages(store, folder, READER_TAG, document)]);
  const [first, ...rest] = texts !== undefined && typeof texts !== "string" ? texts.pages : [];
  if (first !== undefined && Array.isArray(images)) return { texts: [first, ...rest], images };
  if ((await findOriginal(store, folder, document)) === undefined) return undefined;
  source.unavailable();
  throw new ReadingUnavailable();
}

/** A document's images, or undefined when they can't be known now. */
export async function imagesOf(source: ReadingSource, document: ProjectDocument): Promise<readonly PlacedImage[] | undefined> {
  return (await readingOf(source, document))?.images;
}

export async function documentReadings(source: ReadingSource, documents: readonly ProjectDocument[]): Promise<Map<DocumentId, Reading>> {
  const entries = await Promise.all(documents.map(async (document) => [document.id, await readingOf(source, document)] as const));
  return new Map(entries.flatMap(([id, reading]) => (reading === undefined ? [] : [[id, reading] as const])));
}

/** Every place the PDF worker finds each key in each document's text, in either reading of a page that has two (docs/designs/text-documents.md, section 3). */
export async function findPlaces(
  client: Pick<PdfClient, "match">,
  keys: readonly string[],
  documents: readonly { readonly id: DocumentId; readonly texts: readonly PageText[] }[],
): Promise<TextPlace[]> {
  if (keys.length === 0 || documents.length === 0) return [];
  const readTwice = documents.flatMap(({ id, texts }) => {
    const pages = texts.map(secondReading);
    return pages.some((page) => page !== undefined) ? [{ id, pages, texts: pages.map((page) => page?.text ?? { chars: [] }) }] : [];
  });
  const found = await client.match(keys, [...documents, ...readTwice]);
  if ("code" in found) throw new ReadingUnavailable();
  const placesIn = (asked: readonly { readonly id: DocumentId }[], from: number) =>
    found.flatMap(({ document, key, page, start, end }) => {
      const id = asked[document - from]?.id;
      const value = keys[key];
      return id === undefined || value === undefined ? [] : [{ document: id, key: value, page, start, end }];
    });
  const first = placesIn(documents, 0);
  if (readTwice.length === 0) return first;
  const valueOf = ({ document, key }: TextPlace) => `${document}:${key}`;
  const known = Map.groupBy(first, valueOf);
  const second = Map.groupBy(placesIn(readTwice, documents.length), valueOf);
  return [...first, ...[...second].flatMap(([value, places]) => onlyInSecond(readTwice.find(({ id }) => id === places[0]?.document)?.pages ?? [], known.get(value) ?? [], places))];
}

/**
 * `document`'s text file as this build stored it: its page texts and its pictures. Refused with
 * `busy-updating` when it is missing or damaged, for the caller to start the update that prepares
 * the document again; a document whose original is gone cannot be prepared, and says so.
 */
export async function storedReading(source: Pick<ReadingSource, "store" | "folder">, document: ProjectDocument): Promise<Result<StoredTexts>> {
  const { store, folder } = source;
  const missing: Result<never> = { ok: false, error: { code: "original-missing", data: { file: document.file } } };
  try {
    const texts = await readTexts(store, folder, READER_TAG, document);
    if (texts !== undefined && typeof texts !== "string") return { ok: true, value: texts };
    if ((await findOriginal(store, folder, document)) === undefined) return missing;
  } catch {
    // As opening the document does: a folder that cannot be read is told as its original missing.
    return missing;
  }
  return { ok: false, error: { code: "busy-updating" } };
}

/** `document`'s page texts as this build stored them, refused as `storedReading` is. */
export async function storedTexts(source: Pick<ReadingSource, "store" | "folder">, document: ProjectDocument): Promise<Result<readonly PageText[]>> {
  const read = await storedReading(source, document);
  return read.ok ? { ok: true, value: read.value.pages } : read;
}

/** What preparing `document` removed, by kind, as this build stored it, refused as `storedReading` is. */
export async function storedRemoved(source: Pick<ReadingSource, "store" | "folder">, document: ProjectDocument): Promise<Result<readonly RemovalKind[]>> {
  const read = await storedReading(source, document);
  return read.ok ? { ok: true, value: read.value.removed ?? [] } : read;
}
