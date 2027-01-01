import type { IncomingFile } from "../engine/api/facade";

/** A file dropped on the page; `path` is its path inside a dropped folder, and absent for a file dropped by itself. */
export interface DroppedFile {
  readonly file: File;
  readonly path?: string;
}

/** A file the user chose: picked, where a picked folder gives its path, or dropped. */
export type ChosenFile = File | DroppedFile;

/** A pasted text as the engine takes it: a `.txt` file named `name`, in UTF-8. Its path is its own, as a "/" in the name is no folder. */
export function pastedFile(text: string, name: string): IncomingFile {
  const bytes = new TextEncoder().encode(text);
  return { name: `${name}.txt`, path: "Pasted text.txt", type: "text/plain", size: bytes.length, read: () => Promise.resolve(bytes) };
}

/** Files the user chose, as the engine takes them; a folder's files keep their path within it, so a drop sorts as a pick does. */
export const incomingFiles = (files: readonly ChosenFile[]): IncomingFile[] =>
  files.map((chosen) => {
    const { file, path } = chosen instanceof File ? { file: chosen, path: undefined } : chosen;
    return {
      name: file.name,
      path: path ?? (file.webkitRelativePath || file.name),
      type: file.type,
      size: file.size,
      read: async () => new Uint8Array(await file.arrayBuffer()),
    };
  });
