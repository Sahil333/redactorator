import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { EngineError, Result } from "../engine/api/errors";
import type { Session } from "../engine/api/facade";
import type { DocumentHandle, SessionState } from "../engine/api/state";
import type { CheckReport, FileWarnings } from "../engine/model/check";
import type { Mode, WrittenStandIn } from "../engine/model/document";
import { fileKindOf, phaseOf, type DocumentId, type ProjectDocument } from "../engine/model/project";
import { keptFileName, saveCleaned, saveZip } from "./download";
import { zipStored } from "./zip";
import { outputFile, thousands } from "./errors";
import type { useEngineError } from "./useEngineError";

const notApproved = "This document isn't approved yet, so this is a preview.";

export const makingText = (mode: Mode) => `Making and checking the ${outputFile[mode]}…`;


/** What the checked file was written from: in Redact its marks; in Pseudonymise its values replaced by stand-ins, and its boxes; of a text its hidden values, and their places. */
export type Checked = { readonly mode: "text"; readonly values: number; readonly places: number } | { readonly mode: "redact"; readonly marks: number } | { readonly mode: "pseudonymise"; readonly replaced: number; readonly boxes: number };

/** "1 value", "2,892 places". */
const countOf = (count: number, one: string) => `${thousands.format(count)} ${one}${count === 1 ? "" : "s"}`;

const underBoxes = (count: number, one: string, many: string) => `no text is left under the ${count === 1 ? one : `${count} ${many}`}`;

/** What the check found, without the file's metadata. */
function checkedParts(checked: Exclude<Checked, { readonly mode: "text" }>): string[] {
  if (checked.mode === "redact") return [checked.marks === 0 ? "nothing is marked" : underBoxes(checked.marks, "mark", "marks")];
  const { replaced, boxes } = checked;
  const parts = [
    ...(replaced === 0 ? [] : [replaced === 1 ? "1 value is replaced by a stand-in" : `${replaced} values are replaced by stand-ins`]),
    ...(boxes === 0 ? [] : [underBoxes(boxes, "box", "boxes")]),
  ];
  return parts.length === 0 ? ["nothing is marked"] : parts;
}

/** REV-6's line once every check passed, for the notification area: what was checked, and what the file is. */
export function checkedText(checked: Checked): string {
  if (checked.mode === "text") {
    const { values, places } = checked;
    const hidden = values === 0 ? "nothing is hidden" : `${countOf(values, "value")} ${values === 1 ? "is" : "are"} hidden, at ${countOf(places, "place")}`;
    return `Checked: ${hidden}. This is a preview until you approve.`;
  }
  return `Checked: ${[...checkedParts(checked), "and the file's metadata is gone"].join(", ")}. ${notApproved}`;
}

/** Why the last download saved nothing, for the notification area; a new object for each. */
export interface SaveProblem {
  readonly tone: "failure" | "info";
  readonly text: string;
}

/** Chrome opens its save dialog only soon after a click; a long check outlasts that. */
const dialogNotAllowed = (mode: Mode): SaveProblem => ({ tone: "info", text: `The ${outputFile[mode]} is checked. Press Download again to save it.` });
export const notSaved: SaveProblem = { tone: "failure", text: "The file could not be saved, so it may be empty or missing where you picked. Try again." };

/** The pages last shown for a document in a mode. */
type Last = { readonly document: DocumentId; readonly mode: Mode; readonly pages: DocumentHandle } | undefined;

/**
 * The pages last shown for the document in front while its eye is on. Those of the other mode are
 * forgotten once the eye is off; all are when another tab comes in front, as they may no longer be
 * drawn.
 */
function useLastShown(id: DocumentId | undefined, mode: Mode, current: DocumentHandle | undefined, { here, away }: { readonly here: boolean; readonly away: boolean }): Last {
  const [last, setLast] = useState<Last>(undefined);
  if (last !== undefined && (away || last.document !== id || (!here && last.mode !== mode))) setLast(undefined);
  else if (!away && here && current && (last?.pages !== current || last.mode !== mode)) setLast({ document: current.document, mode, pages: current });
  return here && last?.document === id ? last : undefined;
}

/**
 * The documents whose eye is on, each remembered by its tab until the tab closes, and the cleaned
 * pages to show for the document in front: the engine's checked file while there is one, else the
 * pages last shown for it, so that they stay, and nothing can be changed, while their file is made
 * again after an approval, or the new mode's file is made after a switch; those of the other mode
 * are `outdated`.
 */
function useEyeView(id: DocumentId | undefined, mode: Mode, output: DocumentHandle | undefined, { tabs, away, held }: Tabs) {
  const [on, setOn] = useState<ReadonlySet<DocumentId>>(() => new Set());
  if ([...on].some((document) => !tabs.includes(document))) setOn(new Set([...on].filter((document) => tabs.includes(document))));
  const here = id !== undefined && on.has(id);
  const current = output?.document === id ? output : undefined;
  // Pages held back were never shown, so they are not kept as those last shown.
  const kept = useLastShown(id, mode, current, { here: here && !held, away });

  const turn = (document: DocumentId, eye: boolean) =>
    setOn((now) => {
      if (now.has(document) === eye) return now;
      const next = new Set(now);
      if (eye) next.add(document);
      else next.delete(document);
      return next;
    });
  return {
    on: here,
    current,
    pages: here && !held ? (current ?? kept?.pages) : undefined,
    outdated: current === undefined && kept !== undefined && kept.mode !== mode,
    turnOn: (document: DocumentId) => turn(document, true),
    turnOff: (document: DocumentId) => turn(document, false),
  };
}

/**
 * What the eye shows of a document: the preview the engine makes from its marks, or, for an
 * approved one, its last version's kept file, which the engine opens to draw.
 */
interface Maker {
  /** Whether the engine already holds what would be made. */
  readonly ready: () => boolean;
  readonly make: () => Promise<Result<void>>;
}

/** Makes and checks the open document's cleaned file, or shows its kept one, one at a time; a refusal shows, and is handed to `onRefused`. */
function useMaking(maker: Maker, failure: ReturnType<typeof useEngineError>, onRefused: (error: EngineError) => void) {
  const [making, setMaking] = useState(false);
  const inFlight = useRef<Promise<Result<void>> | undefined>(undefined);

  function make(): Promise<Result<void>> {
    if (inFlight.current !== undefined) return inFlight.current;
    // The engine may hold a file made since this render, by an apply that has just ended.
    if (maker.ready()) return Promise.resolve({ ok: true, value: undefined });
    failure.clear();
    setMaking(true);
    const made = maker.make().then((applied) => {
      inFlight.current = undefined;
      setMaking(false);
      if (!applied.ok) {
        failure.failed(applied.error);
        onRefused(applied.error);
      }
      return applied;
    });
    inFlight.current = made;
    return made;
  }

  return { making, make };
}


/** A file to save: its bytes or why there are none, and the ending of its name. */
type ToSave = () => Promise<{ readonly bytes: Result<Uint8Array<ArrayBuffer>>; readonly ending: string; readonly zip?: true }>;

/** What a version's Download saves: its redacted file, its pseudonymised one, or both in one .zip (owner, 25 December 2026). */
export type DownloadChoice = "redacted" | "pseudonymised" | "both";

const modeOf: Record<Exclude<DownloadChoice, "both">, Mode> = { redacted: "redact", pseudonymised: "pseudonymise" };

/** Saves a checked file where the user picks, one save at a time, and says why when nothing was saved; a refusal shows through `failure`. `onSaved` runs once a file is written. */
function useSaving(document: ProjectDocument | undefined, mode: Mode, failure: ReturnType<typeof useEngineError>, onSaved: () => void) {
  // The ref stops a second click before React renders again; the state shows that a save runs.
  const running = useRef(false);
  const [saving, setSaving] = useState(false);
  const [saveProblem, setSaveProblem] = useState<SaveProblem | undefined>(undefined);

  async function save(file: ToSave) {
    // Chrome refuses a second save dialog while one is opening.
    if (document === undefined || running.current) return;
    running.current = true;
    setSaving(true);
    setSaveProblem(undefined);
    try {
      const { bytes, ending, zip } = await file();
      if (!bytes.ok) failure.failed(bytes.error);
      else if (await (zip ? saveZip(bytes.value, document.file, ending) : saveCleaned(bytes.value, document.file, ending, document.format))) onSaved();
    } catch (error) {
      setSaveProblem(error instanceof DOMException && error.name === "SecurityError" ? dialogNotAllowed(mode) : { ...notSaved });
    } finally {
      running.current = false;
      setSaving(false);
    }
  }

  return { saving, saveProblem, save: (file: ToSave) => void save(file) };
}

/** A version's file name's ending: `v2-redacted`, `v2-pseudonymised` (docs/designs/phased-workbench.md, section 8). */
const versionEnding = (number: number, mode: Mode) => `v${number}-${fileKindOf(mode)}`;

/** The kept file on show for an approved document: what it was shown for, its pages, and the stand-ins a pseudonymised one writes. */
interface ShownVersion {
  readonly open: DocumentHandle;
  readonly number: number;
  readonly mode: Mode;
  readonly pages: DocumentHandle;
  readonly standIns: readonly WrittenStandIn[];
}

/** Says what the check found in a version's file just made or read, with its document, or that it found nothing. */
type Warn = (document: DocumentId, mode: Mode, report: CheckReport | undefined) => void;

/** The warnings of the version's file last made, shown or downloaded, kept with its document's id until the next. */
function useVersionWarnings(id: DocumentId | undefined) {
  const [warned, setWarned] = useState<{ readonly document: DocumentId; readonly file: FileWarnings } | undefined>(undefined);
  const warn: Warn = (document, mode, report) => setWarned(report !== undefined && (report.findings.length > 0 || report.more > 0) ? { document, file: { mode, ...report } } : undefined);
  return { warn, versionWarnings: warned?.document === id ? warned?.file : undefined };
}

/**
 * The pages of the kept file of `number`, the approved document's last version, while the engine
 * holds them to draw (`held`: writing any other file in the PDF worker drops them), and the maker
 * that shows it; with no such version, the maker of the preview.
 */
function useVersionShown(
  session: Session,
  { open, held, mode }: { readonly open: DocumentHandle | undefined; readonly held: DocumentHandle | undefined; readonly mode: Mode },
  id: DocumentId | undefined,
  number: number | undefined,
  warn: Warn,
): { readonly pages: DocumentHandle | undefined; readonly standIns: readonly WrittenStandIn[]; readonly maker: Maker } {
  const [shown, setShown] = useState<ShownVersion | undefined>(undefined);
  const current = shown !== undefined && shown.pages === held && shown.open === open && shown.number === number && shown.mode === mode;
  const pages = number !== undefined && current ? shown.pages : undefined;
  const standIns = pages === undefined ? [] : shown?.standIns ?? [];
  if (number === undefined || id === undefined || open === undefined) return { pages, standIns, maker: { ready: () => session.output.bytes().ok, make: () => session.output.apply() } };
  const maker: Maker = {
    ready: () => pages !== undefined,
    make: async () => {
      // A pseudonymised file not made yet is made now, and warns as its check found.
      const result = await session.versions.show(id, number, mode);
      if (!result.ok) return result;
      setShown({ open, number, mode, pages: result.value.pages, standIns: result.value.standIns ?? [] });
      if (result.value.warnings !== undefined) warn(id, mode, result.value.warnings);
      return { ok: true, value: undefined };
    },
  };
  return { pages, standIns, maker };
}

/**
 * Gives a version's file made in `mode`; a pseudonymised file not made yet is made now, and what its
 * check found is said.
 */
function versionFiles(session: Session, warn: Warn) {
  return async (id: DocumentId, number: number, mode: Mode): Promise<Result<Uint8Array<ArrayBuffer>>> => {
    const file = await session.versions.file(id, number, mode);
    warn(id, mode, file.ok ? file.value.warnings : undefined);
    return file.ok ? { ok: true, value: file.value.bytes } : file;
  };
}

/** Saves a version's file, the one chosen whatever the switch shows, or both in one .zip. */
function versionDownloader(fileIn: ReturnType<typeof versionFiles>, save: ReturnType<typeof useSaving>["save"], document: ProjectDocument | undefined) {
  return (number: number, choice: DownloadChoice) =>
    save(async () => {
      if (document === undefined) return { bytes: { ok: false, error: { code: "unknown-document" } }, ending: "" };
      if (choice !== "both") return { bytes: await fileIn(document.id, number, modeOf[choice]), ending: versionEnding(number, modeOf[choice]) };
      const redacted = await fileIn(document.id, number, "redact");
      if (!redacted.ok) return { bytes: redacted, ending: "" };
      const pseudonymised = await fileIn(document.id, number, "pseudonymise");
      if (!pseudonymised.ok) return { bytes: pseudonymised, ending: "" };
      const name = (mode: Mode) => keptFileName(document, versionEnding(number, mode));
      const zip = zipStored([
        { name: name("redact"), bytes: redacted.value },
        { name: name("pseudonymise"), bytes: pseudonymised.value },
      ]);
      return { bytes: { ok: true, value: zip }, ending: `v${number}`, zip: true };
    });
}

/** The documents whose tabs are open, whether another kind of tab is in front of the document's, and whether the original pages stay, as while a mark made on them waits for its type. */
interface Tabs {
  readonly tabs: readonly DocumentId[];
  readonly away: boolean;
  readonly held: boolean;
}

/**
 * The eye's switch between the open document's original and cleaned pages, and Download. Each
 * document's tab keeps its eye on or off. Turning the eye on, or coming back to a document whose
 * eye is on, asks the engine for its file, which shows the file it keeps for the document while
 * that still matches what it was made from, and otherwise makes and checks it again; a refusal
 * leaves the original showing and turns that document's eye off, except when the document was left
 * before its file showed. Download saves that file, asking for it first when the engine holds none;
 * `onSaved` runs once it is written.
 */
export function useCleanedView(
  session: Session,
  { open, output, shownVersion: held, can, mode }: { readonly open: DocumentHandle | undefined; readonly output: DocumentHandle | undefined; readonly shownVersion: DocumentHandle | undefined } & Pick<SessionState, "can" | "mode">,
  document: ProjectDocument | undefined,
  tabs: Tabs,
  failure: ReturnType<typeof useEngineError>,
  onSaved: () => void,
) {
  const id = document?.id;
  // An approved document shows its last version's kept file, whatever the settings are now.
  const latest = document !== undefined && phaseOf(document) === "approved" ? document.versions.at(-1) : undefined;
  const { warn, versionWarnings } = useVersionWarnings(id);
  const { pages: versionPages, standIns: versionStandIns, maker } = useVersionShown(session, { open, held, mode }, id, latest?.number, warn);
  const eye = useEyeView(id, mode, latest === undefined ? output : versionPages, tabs);
  // The notice that the stand-ins file can't be read says why such a refusal turned the eye off.
  const [unreadable, setUnreadable] = useState(0);
  const { making, make } = useMaking(maker, failure, (error) => {
    // Leaving the tab before its file showed opens another document, which is no refusal of the file.
    if (id !== undefined && error.code !== "stale-handle") eye.turnOff(id);
    if (error.code === "stand-ins-unreadable") setUnreadable((count) => count + 1);
  });
  const { saving, saveProblem, save } = useSaving(document, mode, failure, onSaved);
  const fileIn = versionFiles(session, warn);
  const downloadVersion = versionDownloader(fileIn, save, document);

  // Only the document the engine has open can be asked for its file: until then the one left is.
  const inEngine = id !== undefined && open?.document === id;
  // Coming back to a document whose eye is on, or an approval while its cleaned pages show, leaves
  // no file for it: one is asked for once the engine takes an apply.
  const outOfDate = eye.on && eye.current === undefined && inEngine && !making && can.apply;
  const remake = useEffectEvent(() => void make());
  useEffect(() => {
    if (outOfDate) remake();
  }, [outOfDate]);
  // A new mode asks for its file at once, as a press on the eye does, so a refusal, such as an
  // unreadable stand-ins file, turns the eye off rather than leaving it waiting.
  const remakeInMode = useEffectEvent(() => {
    if (eye.on && inEngine) void make();
  });
  useEffect(() => remakeInMode(), [mode]);

  return {
    /** The cleaned pages to show in place of the original, while the eye is on. */
    pages: eye.pages,
    /** Those pages are the other mode's, shown dimmed while the file of the mode switched to is made. */
    outdated: eye.outdated,
    shown: eye.pages !== undefined,
    making,
    saving,
    saveProblem,
    /** Counts the refusals because the stand-ins file can't be read, each of which shows its notice again. */
    unreadable,
    toggle() {
      if (id === undefined) return;
      // Off is at once, even while the file is made again; on waits for the file being made.
      if (eye.pages !== undefined) {
        eye.turnOff(id);
        return;
      }
      if (making) return;
      eye.turnOn(id);
      if (eye.current === undefined) void make();
    },
    /** Shows the original pages again, as New version does, so the draft can be marked. */
    showOriginal() {
      if (id !== undefined) eye.turnOff(id);
    },
    /** The approved document's last version, or the preview of one not approved. */
    /** The approved document's last version, the file chosen. A preview is never downloaded (owner, 25 December 2026): a file is had by approving. */
    download: (choice: DownloadChoice) => {
      if (latest !== undefined) downloadVersion(latest.number, choice);
    },
    downloadVersion,
    /** The bytes of the approved document's last version, the file chosen. */
    latestFile: (choice: Exclude<DownloadChoice, "both">): Promise<Result<Uint8Array<ArrayBuffer>>> =>
      id === undefined || latest === undefined ? Promise.resolve({ ok: false, error: { code: "unknown-document" } }) : fileIn(id, latest.number, modeOf[choice]),
    /** The warnings of the open document's version file last downloaded. */
    versionWarnings,
    /** The stand-ins the version's kept pseudonymised file on show writes, to explain on its pages. */
    versionStandIns,
  };
}
