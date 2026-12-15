// T3 (docs/designs/ocr-and-images.md): code reaches a project's documents only through `joined`,
// `pending` and `everyDocument`, so no code takes a document still being read for a joined one by
// walking the list itself. The typecheck cannot see the rule, so this test reads the source.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, test } from "vitest";

const repository = new URL("../../", import.meta.url).pathname;
const owner = "engine/model/project.ts";

/** Every source file of the app and the engine, its tests left out. */
function sources(folder: string): string[] {
  return readdirSync(join(repository, folder)).flatMap((name) => {
    const path = join(folder, name);
    if (statSync(join(repository, path)).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

// The values whose `documents` is not a project's: a change's, the Session's parts, a write's, a
// message's, a summary's, a count's, a list's on screen, the reading queue's, and a stored file's
// data before it is parsed.
const NOT_A_PROJECT = /^(change|parts|next|written|request|data|listed|panels|tabs|session|at|reach|ocr)$/;

/** Each read of a `documents` that is not known to be another value's: `x.documents`, by the last name of `x`. */
function reads(text: string): string[] {
  const found: string[] = [];
  for (const [, receiver = ""] of text.matchAll(/([\w$]+)\??\s*\.\s*documents\b/g)) if (!NOT_A_PROJECT.test(receiver)) found.push(`${receiver}.documents`);
  // A `documents` taken from a project, or from a value whose type is one, by destructuring.
  for (const [match] of text.matchAll(/\{[^{}]*\bdocuments\b[^{}]*\}\s*(:\s*Project\b|=\s*[\w$.?]*project\b)/gi)) found.push(match);
  return found;
}

describe("the documents list (T3)", () => {
  test("is read by engine/model/project.ts alone; every other file asks for joined, pending or every document", () => {
    const offenders = [...sources("engine"), ...sources("app")]
      .filter((path) => relative(".", path) !== owner)
      .flatMap((path) => reads(readFileSync(join(repository, path), "utf8")).map((read) => `${path}: ${read}`));
    expect(offenders).toEqual([]);
  });

  test("would find a project's documents read directly", () => {
    expect(reads("const all = project.documents;")).toEqual(["project.documents"]);
    expect(reads("view.parts.record.present.project?.documents.find(x)")).toEqual(["project.documents"]);
    expect(reads("const { documents } = parts.record.present.project;")).toHaveLength(1);
    expect(reads("function f({ documents }: Project) {}")).toHaveLength(1);
    expect(reads("const { documents } = written; change.documents.map(f);")).toEqual([]);
  });
});
