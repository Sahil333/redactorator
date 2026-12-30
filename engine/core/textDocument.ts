// A text document's prepared files (docs/designs/text-documents.md, sections 3 and 4): its working
// copy is the text as it came, and its one page is that text laid out. No worker takes part.
import type { Refusal } from "../api/errors";
import type { IncomingFile } from "../api/facade";
import type { DocumentHandle } from "../api/state";
import type { PageText } from "../model/document";
import type { DocumentId } from "../model/project";
import { sheetPage } from "../model/textSheet";
import { layOut } from "../text/layout";
import { decodeSource, isReadAs, isSpace, readSource, type ReadText } from "../text/source";
import type { LoadRuler } from "./ports";
import type { PreparedFiles } from "./stored/projects";

/** A text read, and laid out on its sheet. */
interface Sheet {
  readonly read: ReadText;
  readonly text: PageText;
}

/** `bytes` read as text and laid out; undefined when they are no plain text. */
export async function sheetOf(bytes: Uint8Array, ruler: LoadRuler): Promise<Sheet | undefined> {
  const source = decodeSource(bytes);
  if (source === undefined) return undefined;
  const read = readSource(source);
  return { read, text: layOut(read, await ruler(source)) };
}

/** The most characters a text document can have, counted as code points (docs/designs/text-documents.md, section 5). */
const MOST_CHARACTERS = 300_000;
// UTF-8 takes at most four bytes for each.
const MOST_BYTES = 4 * MOST_CHARACTERS;

/** Why a chosen text is refused before it is read: it is in a folder, whose stray notes are no documents, or its size alone says it is too long. */
export function refusedUnread({ path, size = 0 }: Pick<IncomingFile, "path" | "size">): Refusal["error"] | undefined {
  if (path.includes("/")) return { code: "text-in-folder" };
  return size > MOST_BYTES ? { code: "text-too-long", data: { most: MOST_CHARACTERS } } : undefined;
}

/** Why a chosen text is refused once it is read; undefined for one that can be a document. */
export function refusedText(bytes: Uint8Array): Refusal["error"] | undefined {
  const source = decodeSource(bytes);
  if (source === undefined) return { code: "text-not-plain" };
  let characters = 0;
  for (const _ of source) characters++;
  if (characters > MOST_CHARACTERS) return { code: "text-too-long", data: { characters, most: MOST_CHARACTERS } };
  return readSource(source).entries.every(({ c }) => isSpace(c)) ? { code: "text-empty" } : undefined;
}

/** A text document's original prepared; `text-not-plain` when it is no plain text. */
export async function prepareText(bytes: Uint8Array, ruler: LoadRuler): Promise<PreparedFiles | { readonly code: "text-not-plain" }> {
  const sheet = await sheetOf(bytes, ruler);
  return sheet === undefined ? { code: "text-not-plain" } : { preparedBytes: bytes.slice(), reading: { texts: [sheet.text], images: [] }, removed: [], format: "text" };
}

/** The working copy `bytes` read again; undefined when the stored page text `text` is not what it is read as, so that offsets in the one are not places in the other. */
export function readAgain(bytes: Uint8Array, text: PageText | undefined): ReadText | undefined {
  const source = decodeSource(bytes);
  const read = source === undefined ? undefined : readSource(source);
  return read !== undefined && text !== undefined && isReadAs(read, text) ? read : undefined;
}

/** The handle of a text document's sheet; undefined for a page text with no size, which is no sheet. */
export const sheetHandle = (document: DocumentId, sheet: PageText): DocumentHandle | undefined => sheet.size && { document, pages: [{ index: sheetPage, ...sheet.size }], sheet };
