// A document's versions in a project's folder (docs/designs/phased-workbench.md, section 8):
// `.localguard/versions/<document id>/<random name>/` holds `version.json`, the redacted file
// exactly as downloaded (for an image document also the PDF it was drawn from, which the app
// shows), and once asked for the pseudonymised file with `pseudonymised.json`. They sit beside the
// reader tags' folders, as OCR words do, since a build may make everything in those again.
import { formatFiles, type DocumentFormat } from "../../model/document";
import { everyDocument, RECORDS_FOLDER, type DocumentId, type Project, type Version, type VersionFile } from "../../model/project";
import type { VersionFacts } from "../../model/versions";
import type { Store } from "../../storage/store";
import { parsePseudonymisedFacts, parseVersionFacts, type PseudonymisedFacts } from "../formats/versions";
import { sha256 } from "../hash";
import { readParsed } from "./findings";

const VERSIONS_FOLDER = "versions";
const FACTS = "version.json";
const PSEUDONYMISED_FACTS = "pseudonymised.json";

/** The folder of every version of `document`, which removing it deletes. */
export const versionsPath = (folder: string, document: DocumentId) => `${folder}/${RECORDS_FOLDER}/${VERSIONS_FOLDER}/${document}`;

/** The folder of one version of `document`, named `name`. */
export const versionFolder = (folder: string, document: DocumentId, name: string) => `${versionsPath(folder, document)}/${name}`;

/** A version's file of `kind`, by its name in the folder: a PDF, or for an image or a text document its format's file. */
export const keptName = (kind: VersionFile["kind"], format: DocumentFormat | undefined) => `${kind}${format === undefined ? ".pdf" : formatFiles[format].endings[0]}`;

/** The PDF an image document's kept file was drawn from, which the app shows in its place. */
export const drawnName = (kind: VersionFile["kind"]) => `${kind}-drawn.pdf`;

/** A file kept could not be read back as written, or the store refused it. */
class KeepFailed extends Error {}

const decoder = new TextDecoder();

/** Writes `content` to `path` and reads it back, compared whole (bytes by SHA-256): the file's size and SHA-256, or a throw. */
export async function keep(store: Store, path: string, content: Uint8Array<ArrayBuffer> | string): Promise<{ readonly size: number; readonly sha256: string }> {
  const wanted = typeof content === "string" ? undefined : await sha256(content);
  await store.write(path, content);
  const back = await store.read(path);
  const hash = back && (await sha256(back));
  const same = back !== undefined && (typeof content === "string" ? decoder.decode(back) === content : hash === wanted);
  if (!same || hash === undefined) throw new KeepFailed();
  return { size: back.length, sha256: hash };
}

/** The bytes of `file` in the version's folder, while they are the ones recorded; "changed" when the file is missing or another (section 8). */
export async function readKept(store: Store, folder: string, document: DocumentId, version: Version, file: VersionFile): Promise<Uint8Array<ArrayBuffer> | "changed"> {
  const bytes = await store.read(`${versionFolder(folder, document, version.folder)}/${file.name}`).catch(() => undefined);
  return bytes !== undefined && bytes.length === file.size && (await sha256(bytes)) === file.sha256 ? bytes : "changed";
}

/** A file in the version's folder that is not listed in its entry, as the drawn PDF of an image document; undefined when it is missing. */
export const readUnlisted = (store: Store, folder: string, document: DocumentId, version: Version, name: string): Promise<Uint8Array<ArrayBuffer> | undefined> =>
  store.read(`${versionFolder(folder, document, version.folder)}/${name}`).catch(() => undefined);

/** A version's `version.json`, or undefined when it can't be read. */
export const readFacts = (store: Store, folder: string, document: DocumentId, version: Version): Promise<VersionFacts | undefined> =>
  readParsed(store, `${versionFolder(folder, document, version.folder)}/${FACTS}`, parseVersionFacts);

/** A version's `pseudonymised.json`, or undefined when it can't be read. */
export const readPseudonymisedFacts = (store: Store, folder: string, document: DocumentId, version: Version): Promise<PseudonymisedFacts | undefined> =>
  readParsed(store, `${versionFolder(folder, document, version.folder)}/${PSEUDONYMISED_FACTS}`, parsePseudonymisedFacts);

export const factsPath = (folder: string, document: DocumentId, name: string) => `${versionFolder(folder, document, name)}/${FACTS}`;
export const pseudonymisedFactsPath = (folder: string, document: DocumentId, name: string) => `${versionFolder(folder, document, name)}/${PSEUDONYMISED_FACTS}`;

/**
 * Removes each version folder the record does not name, as a tab that closed during an approval
 * leaves one, and the folders of documents the project no longer has. One that can't be listed or
 * removed waits for the next opening.
 */
export async function removeUnnamed(store: Store, folder: string, project: Project): Promise<void> {
  const root = `${folder}/${RECORDS_FOLDER}/${VERSIONS_FOLDER}`;
  const named = new Map(everyDocument(project).map(({ id, versions }) => [String(id), new Set(versions.map((version) => version.folder))] as const));
  const ids = await store.folders(root).catch((): string[] => []);
  for (const id of ids) {
    const kept = named.get(id);
    if (kept === undefined) {
      await store.remove(`${root}/${id}`).catch(() => undefined);
      continue;
    }
    for (const name of await store.folders(`${root}/${id}`).catch((): string[] => [])) if (!kept.has(name)) await store.remove(`${root}/${id}/${name}`).catch(() => undefined);
  }
}
