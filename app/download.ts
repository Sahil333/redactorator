import { writeWhole } from "../engine/host-browser/stores";
import { formatFiles, imageEnding, type DocumentFormat } from "../engine/model/document";

// Chrome's save dialog, which TypeScript's DOM types leave out.
declare global {
  interface Window {
    showSaveFilePicker(options: {
      readonly suggestedName: string;
      readonly types: readonly { readonly description: string; readonly accept: Record<string, readonly string[]> }[];
    }): Promise<FileSystemFileHandle>;
  }
}

/** The picked file's name without its ending as a PDF or an image file, to name what the app saves. */
export const baseName = (name: string) => name.replace(/\.pdf$/i, "").replace(imageEnding, "").replace(/\.txt$/i, "");

/** Saves `blob` as a download made in this browser: nothing is uploaded. */
export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** What a saved file is, for Chrome's save dialog: its kind's name, and the ending it is saved with. */
interface FileKind {
  readonly description: string;
  readonly ending: string;
}

/** Saves `blob` where the user picks in Chrome's save dialog; a cancelled dialog saves nothing. Nothing is uploaded. */
async function saveAs(blob: Blob, name: string, { description, ending }: FileKind): Promise<void> {
  let file: FileSystemFileHandle;
  try {
    // A name with no ending gives the dialog no type to offer.
    file = await window.showSaveFilePicker({ suggestedName: name, types: ending === "" ? [] : [{ description, accept: { [blob.type]: [ending] } }] });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return;
    throw error;
  }
  await writeWhole(file, blob);
}

/** Saves a PDF where the user picks. */
export const savePdf = (pdf: Blob, name: string) => saveAs(pdf, name, { description: "PDF", ending: ".pdf" });

/**
 * Saves a cleaned file where the user picks, named `<picked file>-<ending>`: a PDF, or for a
 * document made from an image file an image in its format (docs/designs/ocr-and-images.md, G23).
 */
export function saveCleaned(bytes: Uint8Array<ArrayBuffer>, picked: string, ending: string, format: DocumentFormat | undefined): Promise<void> {
  const name = `${baseName(picked)}-${ending}`;
  if (format === undefined) return savePdf(new Blob([bytes], { type: "application/pdf" }), `${name}.pdf`);
  const { name: description, type, endings: [extension] } = formatFiles[format];
  return saveAs(new Blob([bytes], { type }), `${name}${extension}`, { description, ending: extension });
}

/** The name a cleaned file of `document` is saved under, `<picked file>-<ending>` with its own file ending. */
export function keptFileName({ file, format }: { readonly file: string; readonly format?: DocumentFormat }, ending: string): string {
  return `${baseName(file)}-${ending}${format === undefined ? ".pdf" : formatFiles[format].endings[0]}`;
}

/** Saves a ZIP archive where the user picks, named `<picked file>-<ending>.zip`. */
export const saveZip = (bytes: Uint8Array<ArrayBuffer>, picked: string, ending: string) =>
  saveAs(new Blob([bytes], { type: "application/zip" }), `${baseName(picked)}-${ending}.zip`, { description: "ZIP archive", ending: ".zip" });

/** A restored reply's file: the chosen file's name with "-restored" before its ending, or "Restored reply.md" for a pasted one. */
export function restoredFile(chosen: string | undefined): { readonly name: string; readonly markdown: boolean; readonly ending: string } {
  if (chosen === undefined) return { name: "Restored reply.md", markdown: true, ending: ".md" };
  const [, base = chosen, ending = ""] = /^(.+)(\.[^.]+)$/.exec(chosen) ?? [];
  return { name: `${base}-restored${ending}`, markdown: /^\.md$/i.test(ending), ending };
}

/** Saves a restored reply's text, as UTF-8, where the user picks. */
export function saveRestored(text: string, file: ReturnType<typeof restoredFile>): Promise<void> {
  const blob = new Blob([text], { type: file.markdown ? "text/markdown" : "text/plain" });
  return saveAs(blob, file.name, { description: file.markdown ? "Markdown" : "Text", ending: file.ending });
}
