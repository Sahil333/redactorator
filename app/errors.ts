// The sentence a user sees for each error code the app shows, and for each warning of the check.
import type { EngineError, ErrorCode, Refusal } from "../engine/api/errors";
import type { EngineState, ModelState, WaitingFile } from "../engine/api/state";
import type { CheckCode, CheckFinding } from "../engine/model/check";
import type { Mode } from "../engine/model/document";
import { readerErrorCodes, type DownloadErrorCode, type OcrStopCode } from "../engine/model/errors";
import { modelSpec } from "../engine/model/modelSpec";
import { RECORDS_FOLDER } from "../engine/model/project";
import { freeDocuments } from "./account/client";
import { visitorDocuments } from "./account/visitor";
import { plural } from "./marks";

// Refusals name a 0-based page; people count pages from 1.
const shownPage = (data: (key: string) => string) => Number(data("page")) + 1;

/** A place hidden in a text that no longer reads as it did. */
export const textMarkLost = "A hidden value no longer matches the text. Mark it again.";

export const thousands = new Intl.NumberFormat("en-US");

/** Why a text of more than `most` characters is not added; `characters` are counted only once it is read. */
function tooLongText(characters: string, most: string): string {
  const has = characters === "" ? "is too long" : `has ${thousands.format(Number(characters))} characters`;
  return `Not added: this text ${has}, and the most is ${thousands.format(Number(most))}${characters === "" ? " characters" : ""}. Remove some, or add it in parts.`;
}

/** An account's projects in the browser's two folders, not all gathered in one (docs/designs/try-before-sign-in.md, section 5). */
const notTogether = "Some projects could not be brought together. Reload the page to try again.";

const sentences: Partial<Record<ErrorCode, (data: (key: string) => string) => string>> = {
  // A text's has no page.
  "mark-lost": (data) => (data("page") === "" ? textMarkLost : `A mark on page ${shownPage(data)} no longer matches the page. Mark it again.`),
  "extra-text-removed": (data) => `Cleaning would also remove unmarked text next to a mark on page ${shownPage(data)}. The extra letters are highlighted.`,
  "text-moved": (data) => `Other text on page ${shownPage(data)} would move in the cleaned file. This file can't be cleaned here yet.`,
  "partly-covered-drawing": (data) => `A box on page ${shownPage(data)} covers part of a drawing. Draw a box over the whole outlined area, or remove the box.`,
  "drawing-under-value": (data) =>
    `A marked value on page ${shownPage(data)} lies on a drawing, so the value could still show. A pseudonymised file cannot be made. Draw a box over the whole drawing.`,
  "stand-in-missing": (data) =>
    `A marked value on page ${shownPage(data)} is written in a way that cannot take a stand-in. A pseudonymised file cannot be made. Switch to Redact, or change the mark's type to Redacted.`,
  "stand-ins-unreadable": () => "The stand-ins file of this project cannot be read, so pseudonymising and restoring are off. Redaction still works.",
  "stand-in-types-differ": () => "Only stand-ins of one type can be linked. Tick stand-ins of the same type as the one you link into.",
  "stand-in-not-linkable": () => "These stand-ins can no longer be linked, so nothing was linked. Choose again from the stand-ins the list shows now.",
  "spelling-not-linked": () => "This spelling is no longer linked, so there is nothing to split off. The list shows how it is written now.",
  "check-failed": (data) =>
    data("page") === "" ? "The cleaned file failed a check. This file can't be cleaned here yet." : `The cleaned file failed a check on page ${shownPage(data)}. This file can't be cleaned here yet.`,
  "apply-failed": () => "The marks could not be applied. Try again.",
  "restore-failed": () => "This PDF could not be restored. Nothing was changed.",
  "worker-not-running": () => "The PDF engine is not running. Reload the page to try again.",
  "unexpected-reply": () => "The PDF engine sent something unexpected. Reload the page to try again.",
  "unreadable-reply": () => "The PDF engine sent something unreadable. Reload the page to try again.",
  "worker-stopped": () => "The PDF engine stopped. Reload the page to try again.",
  "projects-read-failed": () => "Your projects could not be read. Reload the page to try again.",
  "open-elsewhere": (data) => `“${data("name")}” is open in another tab. Close it there to ${data("doing")} here.`,
  "project-gone": (data) =>
    `“${data("name")}” has changed or gone since this list was shown, perhaps in another tab. The list is up to date now; try again.`,
  "settings-damaged": () => "Your settings could not be read, so the defaults are in use. Changing a setting saves new ones.",
  "settings-newer": () =>
    "Your settings were saved by a newer version of LocalGuard AI, so the defaults are in use and changes are not saved. Reload the page to get the newer version.",
  "left-behind": (data) =>
    data("into") === ""
      ? notTogether
      : `“${data("name")}” is open in another tab, so it stays inside Chrome for now. Close it there, then reload this page to move it.`,
  "not-moved": (data) =>
    data("name") === "" ? notTogether : `Some projects could not be moved into “${data("name")}”, so they stay inside Chrome for now. Reload the page to try again.`,
  "one-project": (data) => `“${data("name")}” is one project's own folder. Choose the folder that holds your projects, or a new empty folder.`,
  "folder-not-chosen": () => "That folder could not be used for your projects. Reload the page, then choose it again.",
  "folder-not-allowed": (data) =>
    `Chrome didn't allow this page to use “${data("name")}”. Allow it in Chrome's settings for this site, then click Reopen again.`,
  "settings-save-failed": () => "Your settings could not be saved. Check that the disk has space, then change the setting again.",
  "change-failed": () => "That change could not be saved. Check that the disk has space, then try again.",
  "import-projects": () =>
    "That folder holds projects rather than being one. To keep your projects there, choose it as your projects folder instead. To import one project, pick that project's own folder.",
  "import-missing": () => `That folder holds no LocalGuard AI project. Choose the folder that holds a project's documents and its ${RECORDS_FOLDER} folder.`,
  "import-damaged": () => "That project's file is damaged, so it can't be imported.",
  "import-newer": () => "That project was saved by a newer version of LocalGuard AI. Reload the page to get it, then import the project again.",
  "import-failed": () => "That project could not be copied in. Check that the disk has space, then import it again.",
  "import-over-limit": (data) =>
    `This project has ${plural(Number(data("needed")), "document")} you have not added before, and you have ${plural(Number(data("left")), "free document")} left.`,
  "unsupported-file": () => "Not added: this is not a PDF, PNG, JPEG, WebP or .txt file.",
  "text-too-long": (data) => tooLongText(data("characters"), data("most")),
  "text-not-plain": () => "Not added: this file is not plain text the app can read. Save it as UTF-8 and add it again.",
  "text-empty": () => "Not added: there is no text in it.",
  "text-in-folder": () => "Not added: text files in a folder are left out. Choose them by name.",
  "image-too-large": () => "Not added: this picture is too large.",
  "image-frames": () => "Not added: this picture has more than one frame.",
  "unsupported-form": () => "This PDF is an XFA form, which can't be cleaned here. Save it as an ordinary PDF in the app that made it, then add it again.",
  "unlock-failed": () => "The password was right, but this PDF can't be opened here. Save a copy without its password in another app, then add that copy.",
  "prepare-failed": () => "This file can't be prepared for cleaning here.",
  "unreadable-file": () => "This file could not be read. Choose it again.",
  "add-save-failed": () => "This file could not be saved in the project. Check that the disk has space, then add it again.",
  "add-while-approving": () => "This file wasn't added while a document was being approved. Add it again once the approval is done.",
  "add-while-applying": () => "This file wasn't added while a document was being previewed. Add it again once the preview is done.",
  "free-limit": () => `Not added: you have used your ${freeDocuments} free documents.`,
  "count-unreachable": () => "Not added: we couldn't reach our server to check how many free documents you have left. Your files stay on this computer. Try again.",
  "original-missing": (data) => `${data("file")} is missing from the project's folder, so it can't be shown. Add the file again with Add documents.`,
  "save-failed": () => "Your latest changes could not be saved. Check that the disk has space; the next change tries again.",
  "approval-failed": () => "The documents' text could not be read, so nothing was approved. Reload the page and approve again.",
  "proposals-open": () => "Check the hidden values first",
  "search-running": () => "Checking for hidden values",
  "search-failed": () => "Couldn't check against your other documents.",
  "newer-release": () => "This project was changed in a newer version. Those changes aren't shown here.",
  "approved": () => "Start a new version to make changes.",
  "version-file-changed": () => "This file was changed or removed outside the app.",
  "earlier-release": () => "This project was changed in an earlier version. Those changes aren't shown here.",
  "approve-again": () => "Approve each document once more to keep its file.",
  "spread-failed": () => "The other places of this value couldn't be marked. Approving the document marks them.",
  "busy-adding": () => "Documents are being added. Try again once they are in the project.",
  "busy-approving": () => "A document is being approved. Try again once the approval is done.",
  "busy-applying": () => "A preview is being made. Try again once it is shown.",
  "busy-updating": () => "Documents are being updated for this version of LocalGuard AI. Try again once they are updated.",
  "still-reading": () => "This document is still being read.",
  "busy-joining": () => "A document is being added to the project's work. Try again in a moment.",
  "waiting-for-auto": () => "Waiting for Auto",
  "remove-while-busy": () => "This document cannot be removed while work is running on it.",
  "detector-not-started": () => "Auto mode could not start. Try again.",
  "recognizer-failed": () => "Auto mode could not load its rules. Try again.",
  "detector-failed": () => "Auto mode stopped because of an error.",
};

/** What a visitor may add, where files are added and why one was not. */
export const visitorLimitText = `You can add ${visitorDocuments} documents without signing in.`;

/** A visitor's sentences, in place of a free account's (docs/designs/try-before-sign-in.md, section 3). */
const visitorSentences: typeof sentences = {
  "free-limit": () => visitorLimitText,
  "count-unreachable": () => "This browser couldn't keep count of your documents. Reload the page and try again.",
  "import-over-limit": (data) =>
    `This project has ${plural(Number(data("needed")), "document")}, and you can add ${data("left") === "0" ? "no" : data("left")} more without signing in.`,
};

/** What the file made in each mode is called in the sentences about making, checking and saving it. */
export const outputFile: Record<Mode, string> = { redact: "cleaned file", pseudonymise: "pseudonymised file" };

const checkPage = "Check the page before you share the file.";

/**
 * What the check found in a file it gave out (docs/designs/warn-never-refuse.md): that the file was
 * made, what was found and where (`on`: "on page 3", or "" for the whole file), and what to do.
 */
const warningSentences: Readonly<Record<CheckCode, (file: string, on: string) => string>> = {
  "extra-text-removed": (file, on) => `The ${file} was made, but unmarked text next to a mark ${on} was removed too. The removed letters are highlighted. ${checkPage}`,
  "text-moved": (file, on) => `The ${file} was made, but other text ${on} moved in it. ${checkPage}`,
  "check-failed": (file, on) =>
    on === ""
      ? `The ${file} was made, but it failed a check, so something you marked may still be in it. Check the whole file before you share it.`
      : `The ${file} was made, but it failed a check ${on}, so something you marked may still be there. ${checkPage}`,
  "partly-covered-drawing": (file, on) =>
    `The ${file} was made, but a box ${on} covers only part of a drawing, so the drawing stays in the file, under the box too. Draw a box over the whole outlined area, or remove the box.`,
  "drawing-under-value": (file, on) => `The ${file} was made, but a marked value ${on} lies on a drawing that stays in the file, so the value could still show. Draw a box over the whole drawing.`,
  "stand-in-missing": (file, on) =>
    `The ${file} was made, but a letter other than the stand-in's is still where a marked value was ${on}. ${checkPage} To remove it, switch to Redact, or change the mark's type to Redacted.`,
  "text-differs": () => "Some text you did not hide has changed. Compare it with the original.",
};

/** What to tell the user about a finding of the check in the file made in `mode`, of a text document when `isText`. */
export function warningText({ code, page }: CheckFinding, mode: Mode, isText = false): string {
  if (isText && code === "check-failed") return "Something you hid may still be in this text. Read it through before you use it.";
  return warningSentences[code](outputFile[mode], page === undefined ? "" : `on page ${page + 1}`);
}

/** What to tell the user about the findings past those listed. */
export const moreWarningsText = (more: number): string => `The check found ${plural(more, "more problem")} in this file. Check the whole file before you share it.`;

/**
 * What went wrong with the projects folder: the engine's problem; a picked folder that is another
 * account's own, which only the app refuses (docs/designs/accounts-and-offline.md, section 10); or that
 * nothing says whose the visitor's folder is (docs/designs/try-before-sign-in.md, section 5).
 */
export type FolderProblem = EngineError | { readonly code: "visitor-unreadable" } | { readonly code: "another-account"; readonly data: { readonly name: string } };

/** What to tell the user about a folder problem. */
export function folderProblemText(problem: FolderProblem): string | undefined {
  if (problem.code === "visitor-unreadable") return "Projects made in this browser before you signed in can't be read.";
  if (problem.code === "another-account")
    return `“${problem.data.name}” is another account's folder. Sign in with that account to see its projects, or choose the folder that holds your projects.`;
  return errorText(problem);
}

/** Why a file chosen for restore was refused: its bytes are not UTF-8. */
export const notPlainText = "This file is not plain text, so it cannot be restored.";

/** Why a restore opened no tab: the engine's refusal, a chosen file that is not UTF-8, or a pasted text with none of the project's stand-ins, which may be one still to be cleaned. */
export type RestoreRefusal = EngineError | { readonly code: "not-plain-text" } | { readonly code: "no-stand-ins" };

/** What to tell the user about a refused restore. */
export function restoreRefusalText(refusal: RestoreRefusal): string | undefined {
  if (refusal.code === "not-plain-text") return notPlainText;
  return refusal.code === "no-stand-ins" ? "No stand-ins of this project are in this text." : errorText(refusal);
}

// The sentences for a chosen file speak of a file, and say that it was not added, which the open dialog shows.
const pasteRefusals: Partial<Record<ErrorCode, string>> = {
  "free-limit": `You have used your ${freeDocuments} free documents.`,
  "count-unreachable": "We couldn't reach our server to count this document: try again.",
  "add-save-failed": "This text could not be saved: check that the disk has space.",
  "text-empty": "There is no text to add: paste it again.",
  "text-not-plain": "This text holds characters the app can't read: paste it again as plain text.",
};

/** Why a pasted text was not added to the project, as a visitor is told it when `isVisitor`. */
export const pasteRefusalText = (error: EngineError, isVisitor: boolean): string =>
  (isVisitor && error.code in visitorSentences ? undefined : pasteRefusals[error.code]) ?? errorText(error, isVisitor) ?? "This text could not be added: try again.";

/** "a", "a and b", or "a, b and c". */
function listed(items: readonly string[]): string {
  const last = items.at(-1) ?? "";
  return items.length < 2 ? last : `${items.slice(0, -1).join(", ")} and ${last}`;
}

/**
 * What to say of a joined document with pages OCR gave no words (docs/designs/ocr-and-images.md,
 * section 16): which pages, 0-based, or that it could not be read at all.
 */
export function unreadText(file: string, pages: readonly number[], all: boolean): string {
  if (all) return `${file} could not be read. Draw boxes by hand, or remove it and add it again.`;
  const numbers = listed(pages.map((page) => String(page + 1)));
  return pages.length === 1 ? `Page ${numbers} of ${file} was not read. Draw boxes on it by hand.` : `Pages ${numbers} of ${file} were not read. Draw boxes on them by hand.`;
}

/** Why the reading queue stopped, said with "Try again" beside it; for a page interrupted twice, its document and 0-based page. */
export function stoppedText(code: OcrStopCode | "interrupted", interrupted?: { readonly file: string; readonly page: number }): string {
  if (code === "save-failed") return "What was read could not be saved. Try again.";
  if (code === "interrupted" && interrupted !== undefined) return `Reading ${interrupted.file} stopped at page ${interrupted.page + 1}. Try again to read the pages after it.`;
  return "Reading scanned pages could not start. Try again, or turn it off in Settings.";
}

/** What to tell the user, or a visitor when `isVisitor`, about `error`: the worker's own sentence, or the app's; undefined for one the app never shows. */
export function errorText(error: EngineError | undefined, isVisitor = false): string | undefined {
  if (error === undefined) return undefined;
  return error.message ?? ((isVisitor ? visitorSentences[error.code] : undefined) ?? sentences[error.code])?.((key) => String(error.data?.[key] ?? ""));
}

/**
 * What stands between the open document and a run of Auto: one going on it already; its own waiting in
 * the Auto queue; one going on another document, by its file's name, after which a run asked for now
 * has its turn (docs/designs/auto-queue.md); or, with none of those, the model being looked for, which
 * disables Auto (docs/designs/model-stage.md, Technical Plan, section 13).
 */
export type Lock = { readonly kind: "running" } | { readonly kind: "waiting" } | { readonly kind: "elsewhere"; readonly name: string } | { readonly kind: "checking" };

/** What the lock means for a press of Run Auto, said as its description and its hover text; during a run on this document it is Stop. */
export function autoLockText(lock: Lock | undefined): string | undefined {
  if (lock?.kind === "elsewhere") return `Auto is running on ${lock.name}, so this document will wait its turn.`;
  return lock?.kind === "checking" ? "Checking for the model." : undefined;
}

const ordinals = new Intl.PluralRules("en", { type: "ordinal" });
const endings: Partial<Record<Intl.LDMLPluralRule, string>> = { one: "st", two: "nd", few: "rd" };

/** A place in the Auto queue, counted from 1: "next", "2nd", "3rd". */
export const queuePlace = (place: number): string => (place === 1 ? "next" : `${place}${endings[ordinals.select(place)] ?? "th"}`);

/** Why a waiting document's run could not start, and what to do, for `code`. */
function notRunReason(code: ErrorCode): string {
  if (code.startsWith("model-")) return "Run Auto there to get the model again.";
  if (code === "original-missing") return "The file is gone from the project's folder. Add it again with Add documents.";
  return errorText({ code }) ?? "Run Auto there again.";
}

/** What the notification area says of documents whose turn in the Auto queue came and whose run could not start for `code`. */
export const notRunText = (files: readonly string[], code: ErrorCode): string => `Auto did not run on ${listed(files)}. ${notRunReason(code)}`;

/** Why values can't be changed while the cleaned pages, or a cleaned text, show. */
export const valuesOnOriginal = (isText: boolean) => `Values can be changed on the original ${isText ? "text" : "pages"}.`;

/** Why Undo stops during a run, with steps from before it left (docs/designs/phased-workbench.md, section 6). */
export const earlierStepsText = "Earlier steps can be undone once Auto has finished.";

/** What a run says as it ends when it found only values already listed or kept visible. */
export const nothingNewText = "Auto found nothing new.";

/**
 * What the visually hidden live region tells a screen reader of the runs, each once: that the open
 * document waits for one; that one started, on the open document or on `file`; and that it ended, with
 * how many values it found, and which waiting document is next
 * (docs/designs/model-stage.md, appendix C, C5; docs/designs/auto-queue.md).
 */
export const runAnnouncements = {
  waiting: (file: string) => `${file} waits for Auto.`,
  started: (file?: string) => `Auto is running on ${file ?? "this document"}.`,
  next: (file: string) => `Auto goes on with ${file}.`,
  finished: (values: number) => (values === 0 ? "Auto has finished." : `Auto has finished, ${plural(values, "value")} found.`),
};

export const modelMegabytes = `${Math.round(modelSpec.files.reduce((sum, file) => sum + file.size, 0) / 1e6)} MB`;
const modelSize = `about ${modelMegabytes}`;

/** The download question's words (docs/designs/model-stage.md, Detailed Implementation Plan, P4). */
export const downloadQuestion = {
  title: "Download the model?",
  text: `Auto can find more with a model. It is a ${modelMegabytes} download, kept in this browser.`,
};

/** Why "Remove the model" is disabled: a run that has a model stage is going, or the model downloads (owner, 10 December 2026). */
export const removeRefusals = {
  inUse: "The model is in use. Remove it when Auto has finished.",
  downloading: "The model is downloading. Remove it when the download has finished.",
};

export const withoutTheModel = "To run Auto without the model, switch the model off.";

/** What the download's popover says after the download failed with `code`: its first sentence, as the title, and the rest. */
export function downloadFailedText(code: DownloadErrorCode): { readonly title: string; readonly text: string } {
  if (code === "storage-full") return { title: "There is not enough space to keep the model.", text: `It needs ${modelSize} free. Free some space, then download again. ${withoutTheModel}` };
  return { title: "The model could not be downloaded.", text: withoutTheModel };
}

/** "312 of 665 MB": whole megabytes done, of all; all of them, once done, as the total is rounded. */
const amountText = (done: number, of: number) => `${done >= of ? Math.round(done / 1e6) : Math.floor(done / 1e6)} of ${Math.round(of / 1e6)} MB`;

/** "4.2 MB/s", or "650 KB/s" below a megabyte a second. */
const speedText = (bytesASecond: number) => (bytesASecond >= 1e6 ? `${(bytesASecond / 1e6).toFixed(1)} MB/s` : `${Math.max(1, Math.round(bytesASecond / 1e3))} KB/s`);

/** "less than a minute left", "about 12 min left", "about 1 h 20 min left". */
function timeLeftText(seconds: number): string {
  if (seconds < 60) return "less than a minute left";
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return `about ${minutes} min left`;
  const hours = Math.floor(minutes / 60);
  return minutes % 60 === 0 ? `about ${hours} h left` : `about ${hours} h ${minutes % 60} min left`;
}

const downloadQuarters = ["The model is downloading.", "A quarter of the model is downloaded.", "Half of the model is downloaded.", "Three quarters of the model are downloaded."] as const;

/** The download popover's words, and what a screen reader is told of the download (docs/designs/model-stage.md, appendix D). */
export const downloadProgress = {
  title: "Downloading the model",
  downloading: downloadQuarters[0],
  ready: "The model is ready.",
  amount: amountText,
  /** "312 of 665 MB · 4.2 MB/s · about 1 min left", or, until a speed is known, "312 of 665 MB · Working out time left…". */
  line: (amount: string, bytesASecond: number | undefined, bytesLeft: number) =>
    bytesASecond === undefined ? `${amount} · Working out time left…` : `${amount} · ${speedText(bytesASecond)} · ${timeLeftText(bytesLeft / bytesASecond)}`,
  kept: (done: number, of: number) => `${amountText(done, of)} are kept; downloading again fetches the rest.`,
  /** Said once as the download starts, at each quarter of it (0 to 3), and when it fails; nothing else. */
  said: (state: ModelState, quarter: number): string | undefined => {
    if (state.is === "failed") return downloadFailedText(state.code).title;
    return state.is === "downloading" ? downloadQuarters[quarter] : undefined;
  },
};

/** How many of a project's files wait for a password, on its tile on Home and, as a sentence, in its notice. */
export const needPasswordText = (count: number): string => (count === 1 ? "1 file needs a password" : `${count} files need a password`);

// Their sentences for a document, or for a project as it opens, do not say what became of the file.
const waitingRefusals: Partial<Record<ErrorCode, string>> = {
  "remove-while-busy": "This file can't be removed yet. Try again once the current work is done.",
  "newer-release": "This file was not removed. Remove it in the newer version that changed this project.",
};

/** Why a file that needs a password, or can't be used, was not removed from the project. */
export const waitingRefusalText = (error: EngineError): string | undefined => waitingRefusals[error.code] ?? errorText(error);

const damagedCopyText = "The project's copy of this file is damaged or missing. Remove it here, then add the file again.";

/** Why a file listed in the project can't be used; undefined for one that needs a password. A reason with no sentence of its own is that it can't be prepared. */
export function waitingFileText(file: WaitingFile): string | undefined {
  if (file.state === "unusable") return damagedCopyText;
  return file.state === "cannot-clean" ? (errorText({ code: file.code }) ?? errorText({ code: "prepare-failed" })) : undefined;
}

const engineStoppedText = "The PDF engine stopped. Reload the page, then type the password again.";

// The sentences for a file the user chose say to add it again, which would list a waiting file twice.
const passwordRefusals: Partial<Record<ErrorCode, string>> = {
  "add-save-failed": "This file could not be saved in the project. Check that the disk has space, then type its password again.",
  "worker-stopped": engineStoppedText,
  "worker-not-running": engineStoppedText,
  "unexpected-reply": engineStoppedText,
  "unreadable-reply": engineStoppedText,
};

/** Why a password could not be tried, or its files not added: the engine stopped, or the change could not be saved; undefined for work under way. */
export const passwordProblem = (error: EngineError): string | undefined => (error.code === "change-failed" ? errorText(error) : passwordRefusals[error.code]);

/** Whether a file refused with `code` can't be used, which its row then says with the reason. */
const isUnusable = (code: ErrorCode) => code === "unreadable-file" || readerErrorCodes.some((each) => each === code);

/**
 * What to say of the files a password opened that were not added, each sentence once. Those past the
 * free limit are not among them: the limit notice shows in the same section.
 */
export function passwordWarnings(refused: readonly Refusal[], isVisitor: boolean): readonly string[] {
  const unusable = refused.filter(({ error }) => isUnusable(error.code));
  const [first] = unusable;
  const waiting = refused.filter(({ error }) => error.code !== "free-limit" && !isUnusable(error.code)).flatMap(({ error }) => passwordRefusals[error.code] ?? errorText(error, isVisitor) ?? []);
  return [...new Set(waiting), ...(first === undefined ? [] : [unusable.length === 1 ? `${first.file} can't be used.` : `${unusable.length} files can't be used.`])];
}

/** Why no password can be tried while no document can be added. */
export const passwordWaitsText = (worker: EngineState["worker"]): string => (worker.status === "stopped" ? engineStoppedText : "You can type a password once the current work is done.");

/** How many files a password added. */
export const addedText = (added: number): string => `${plural(added, "file")} added.`;
