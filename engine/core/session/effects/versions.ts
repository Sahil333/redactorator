// A document's versions (docs/designs/phased-workbench.md, sections 2 and 8): New version, Discard
// draft, a version's file, and a version's kept file on show. A kept file is read and checked
// against its hash with no document open; the pseudonymised file is made the first time it is
// downloaded or shown,
// kept, read back and recorded before it is handed over.
import type { Result } from "../../../api/errors";
import type { Session, VersionDownload, VersionShown } from "../../../api/facade";
import type { DocumentHandle } from "../../../api/state";
import type { Mode, PageModel, WrittenStandIn } from "../../../model/document";
import { isPageIndex } from "../../../model/geometry";
import type { Mark } from "../../../model/marks";
import { everyDocument, fileKindOf, type DocumentId, type Project, type ProjectDocument, type Version } from "../../../model/project";
import { stages } from "../../../model/detection";
import { reanchor } from "../../../model/textAnchor";
import { READER_TAG } from "../../../pdf-protocol/messages";
import { pseudonymisedJson } from "../../formats/versions";
import type { PdfClient } from "../../pdf-client/client";
import type { ImageCodec, LoadRuler } from "../../ports";
import { everyFindingsFile } from "../../stored/findings";
import { recordsIn } from "../../stored/projects";
import { drawnName, keep, keptName, pseudonymisedFactsPath, readFacts, readKept, readPseudonymisedFacts, readUnlisted, versionFolder } from "../../stored/versions";
import type { SessionChange } from "../changes";
import type { SessionView } from "../gate";
import { writeFile } from "./apply";
import type { ReadingSource } from "./readings";
import { giveStandIns, textsOf, type Giving } from "./standIns";
import { shownText } from "./textFile";

/** What versions use: where the project is kept and the PDF worker, the gate, how changes and files land, and the build's name. */
interface VersionsHost {
  readonly source: ReadingSource & { readonly client: Pick<PdfClient, "apply" | "show" | "encode" | "cutProfile"> };
  readonly codec: ImageCodec;
  readonly ruler: LoadRuler;
  allowed(command: "version" | "discard" | "query" | "versionMade" | "versionShow", document: DocumentId): Result<SessionView>;
  dispatch(change: SessionChange): void;
  /** Dispatches a change to the project record, which saves it. */
  change(change: SessionChange): void;
  readonly giving: Omit<Giving, "source" | "dispatch">;
  readonly build: string;
}

const documentIn = (project: Project, id: DocumentId) => everyDocument(project).find((document) => document.id === id);
const changed: Result<never> = { ok: false, error: { code: "version-file-changed" } };

/** The document and its version `number`, or why there is none. */
function versionOf(view: SessionView, document: DocumentId, number: number): Result<{ readonly record: ProjectDocument; readonly version: Version }> {
  const record = documentIn(view.parts.record.present.project, document);
  const version = record?.versions.find((each) => each.number === number);
  return record !== undefined && version !== undefined ? { ok: true, value: { record, version } } : { ok: false, error: { code: "no-version" } };
}

/** `marks` placed on the document's current text, or "mark-lost" when one can't be. */
async function placedOn(source: VersionsHost["source"], record: ProjectDocument, marks: readonly Mark[]): Promise<Result<readonly Mark[]>> {
  const texts = await textsOf(source, record);
  if (!texts.ok) return texts;
  const placed: Mark[] = [];
  for (const mark of marks) {
    if (mark.target.kind !== "text") {
      placed.push(mark);
      continue;
    }
    const target = reanchor(mark.target, texts.value);
    if (target === "lost") return { ok: false, error: { code: "mark-lost" } };
    placed.push({ ...mark, target });
  }
  return { ok: true, value: placed };
}

/** `versions`: start, discard, a version's file, and showing it. */
export function versionsOf(host: VersionsHost): Session["versions"] {
  const { source, allowed, dispatch, change } = host;
  const { store, folder } = source;

  /**
   * The pseudonymised file of `version`, made now from its marks, placed again on the current
   * working copy's text, in its colour, with stand-ins given to this document's values; kept and
   * read back in its folder, then recorded, before it is handed over.
   */
  async function made(view: SessionView, record: ProjectDocument, version: Version) {
    if (view.parts.viewer.handle?.document !== record.id) return { ok: false, error: { code: "stale-handle" } } as const;
    const facts = await readFacts(store, folder, record.id, version);
    if (facts === undefined) return changed;
    const marks = await placedOn(source, record, facts.marks);
    if (!marks.ok) return marks;
    // The version's own one value merges, whatever its draft has made of them since; but what the draft split of another document's merge is two values here too.
    const approved = { ...record, oneValues: [...facts.oneValues, ...record.oneValues.filter(({ rows }) => rows.length === 1)] };
    const given = await giveStandIns(view, { ...host.giving, source, dispatch }, approved, marks.value);
    if (!given.ok) return given;
    const written = await writeFile({ source, client: source.client, codec: host.codec, ruler: host.ruler }, approved, { marks: marks.value, given: given.value }, facts.appearance);
    if (!written.ok) return written;
    const { bytes, image, warnings, written: standIns } = written.value;
    const at = versionFolder(folder, record.id, version.folder);
    const name = keptName("pseudonymised", record.format);
    try {
      const kept = await keep(store, `${at}/${name}`, image ?? bytes);
      if (image !== undefined) await keep(store, `${at}/${drawnName("pseudonymised")}`, bytes);
      await keep(store, pseudonymisedFactsPath(folder, record.id, version.folder), pseudonymisedJson({ name, ...kept, build: host.build, warnings, standIns }));
      change({ type: "versionFileKept", document: record.id, number: version.number, file: { kind: "pseudonymised", name, ...kept }, standIns: standIns.map(({ standIn }) => standIn) });
    } catch {
      return { ok: false, error: { code: "save-failed" } } as const;
    }
    if (!(await host.giving.flush())) return { ok: false, error: { code: "save-failed" } } as const;
    // For an image document the file is the image, and its pages are drawn from the PDF it was made from.
    return { ok: true, value: { bytes: image ?? bytes, drawn: bytes, warnings, standIns } } as const;
  }

  /** A kept file of `version`, with what its check found, as recorded; but for a redacted file that is no text. */
  async function keptFile(record: ProjectDocument, version: Version, kept: Version["files"][number]): Promise<Result<VersionDownload>> {
    const bytes = await readKept(store, folder, record.id, version, kept);
    if (bytes === "changed") return changed;
    if (kept.kind === "redacted") {
      // A text is copied as well as saved, and warns each time (docs/designs/text-documents.md, section 2).
      const approved = record.format === "text" ? await readFacts(store, folder, record.id, version) : undefined;
      return { ok: true, value: { bytes, ...(approved && { warnings: approved.warnings }) } };
    }
    const facts = await readPseudonymisedFacts(store, folder, record.id, version);
    return facts === undefined ? changed : { ok: true, value: { bytes, warnings: facts.warnings } };
  }

  /** `work` done while the PDF worker is held for a version's file: no apply or approval writes in it meanwhile. */
  async function holdingWorker<T>(work: () => Promise<T>): Promise<T> {
    dispatch({ type: "versionWriting" });
    try {
      return await work();
    } finally {
      dispatch({ type: "versionWritten" });
    }
  }

  /**
   * Shows `version`'s kept file in `mode` in the PDF worker, as the output to draw: `drawn`, the bytes of one made just
   * now, else those kept; with the stand-ins `written` in it, which explain it on its pages.
   */
  async function showing(record: ProjectDocument, version: Version, mode: Mode, written?: readonly WrittenStandIn[], drawn?: Uint8Array<ArrayBuffer>): Promise<Result<VersionShown>> {
    if (record.format === "text") return showingText(record, version, mode, written, drawn);
    const [bytes, facts] = await Promise.all([drawn === undefined ? shownBytes(record, version, mode) : ({ ok: true, value: drawn } as const), readFacts(store, folder, record.id, version)]);
    if (!bytes.ok) return bytes;
    const [first, ...rest] = (facts?.pages ?? []).flatMap(({ width, height }, index): PageModel[] => (isPageIndex(index) ? [{ index, width, height }] : []));
    if (first === undefined) return changed;
    const refused = await source.client.show(bytes.value);
    if (refused !== undefined) return { ok: false, error: refused };
    const handle: DocumentHandle = { document: record.id, pages: [first, ...rest] };
    dispatch({ type: "versionShown", shown: handle });
    return { ok: true, value: { pages: handle, ...(written && { standIns: written }) } };
  }

  /**
   * Shows a text document's file of `version`, which no worker holds: `bytes`, one made just now, else the kept one. Its
   * size, and where its stand-ins stand, come from laying it out, as this build does.
   */
  async function showingText(record: ProjectDocument, version: Version, mode: Mode, written: readonly WrittenStandIn[] = [], bytes?: Uint8Array<ArrayBuffer>): Promise<Result<VersionShown>> {
    const kept = bytes === undefined ? await shownBytes(record, version, mode) : ({ ok: true, value: bytes } as const);
    if (!kept.ok) return kept;
    const shown = await shownText(record.id, kept.value, written.map(({ standIn }) => standIn), host.ruler).catch(() => undefined);
    if (shown === undefined) return { ok: false, error: { code: "apply-failed" } };
    dispatch({ type: "versionShown", shown: shown.handle });
    return { ok: true, value: { pages: shown.handle, standIns: shown.standIns } };
  }

  /** The bytes to show of `version`'s file in `mode`: the file itself, or for an image document the PDF it was drawn from. */
  async function shownBytes(record: ProjectDocument, version: Version, mode: Mode): Promise<Result<Uint8Array<ArrayBuffer>>> {
    const kind = fileKindOf(mode);
    const file = version.files.find((each) => each.kind === kind);
    if (file === undefined) return changed;
    const kept = await readKept(store, folder, record.id, version, file);
    if (kept === "changed") return changed;
    if (record.format === undefined || record.format === "text") return { ok: true, value: kept };
    const drawn = await readUnlisted(store, folder, record.id, version, drawnName(kind));
    return drawn === undefined ? changed : { ok: true, value: drawn };
  }

  return {
    start(document) {
      const at = allowed("version", document);
      if (!at.ok) return at;
      const record = documentIn(at.value.parts.record.present.project, document);
      if (record?.draft !== undefined) return { ok: false, error: { code: "has-draft" } };
      if (record === undefined || record.versions.length === 0) return { ok: false, error: { code: "no-version" } };
      change({ type: "draftStarted", document });
      return { ok: true, value: undefined };
    },
    discard(document) {
      const at = allowed("discard", document);
      if (!at.ok) return at;
      const record = documentIn(at.value.parts.record.present.project, document);
      if (record === undefined || record.versions.length === 0) return { ok: false, error: { code: "no-version" } };
      if (record.draft === undefined) return { ok: false, error: { code: "no-draft" } };
      // The draft's findings end, with their files.
      const open = at.value.parts.findings.present.get(document);
      const ending = stages.filter((stage) => open?.[stage] !== undefined);
      if (ending.length > 0) dispatch({ type: "findingsClosed", document, stages: ending });
      for (const path of everyFindingsFile(recordsIn(folder, READER_TAG), document)) host.giving.file(path, undefined);
      change({ type: "draftDiscarded", document });
      return { ok: true, value: undefined };
    },
    async file(document, number, mode) {
      const at = allowed("query", document);
      if (!at.ok) return at;
      const found = versionOf(at.value, document, number);
      if (!found.ok) return found;
      const { record, version } = found.value;
      const kept = version.files.find(({ kind }) => kind === fileKindOf(mode));
      if (kept !== undefined) return keptFile(record, version, kept);
      if (mode === "redact") return changed;
      const making = allowed("versionMade", document);
      if (!making.ok) return making;
      const file = await holdingWorker(() => made(making.value, record, version));
      return file.ok ? { ok: true, value: { bytes: file.value.bytes, warnings: file.value.warnings } } : file;
    },
    async show(document, number, mode) {
      const at = allowed("versionShow", document);
      if (!at.ok) return at;
      if (at.value.parts.viewer.handle?.document !== document) return { ok: false, error: { code: "stale-handle" } };
      const found = versionOf(at.value, document, number);
      if (!found.ok) return found;
      const { record, version } = found.value;
      if (mode === "redact") return holdingWorker(() => showing(record, version, mode));
      if (version.files.some(({ kind }) => kind === "pseudonymised")) {
        // The stand-ins the kept file writes are in its `pseudonymised.json`.
        const facts = await readPseudonymisedFacts(store, folder, record.id, version);
        return holdingWorker(() => showing(record, version, mode, facts?.standIns));
      }
      // The pseudonymised file not made yet is made now, kept and recorded, then shown: a later download gives back the same file.
      const making = allowed("versionMade", document);
      if (!making.ok) return making;
      return holdingWorker(async () => {
        const file = await made(making.value, record, version);
        if (!file.ok) return file;
        const shown = await showing(record, version, mode, file.value.standIns, file.value.drawn);
        return shown.ok ? { ok: true, value: { ...shown.value, warnings: file.value.warnings } } : shown;
      });
    },
  };
}
