import { statSync } from "node:fs";
import { homedir } from "node:os";
import { join, sep } from "node:path";

/** The data folder, outside the repository, from `REDACTORATOR_DATA`; by default `~/redactorator-data/phase-6`. */
export const dataFolder = (setting: string | undefined): string => setting ?? join(homedir(), "redactorator-data", "phase-6");

/**
 * The published model piece that `address`, a path under `/models/`, names in the data folder's
 * `models/published/`, if there is one; never a file outside that folder.
 */
export function publishedFile(data: string, address: string): { readonly path: string; readonly size: number } | undefined {
  const published = join(data, "models", "published");
  // The URL parser resolves dot segments, so the path stays under `published`; the check holds it there all the same.
  const path = join(published, new URL(address, "http://pieces").pathname);
  const file = path.startsWith(`${published}${sep}`) ? statSync(path, { throwIfNoEntry: false }) : undefined;
  return file?.isFile() === true ? { path, size: file.size } : undefined;
}
