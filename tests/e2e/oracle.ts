import { execFile } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { PointBox } from "./app";

/** PDF user space as the outside checker reads it: points, origin bottom-left. */
type UserBox = readonly [number, number, number, number];

/** A box on a 1-based page, in PDF user space. */
export type Region = { readonly page: number; readonly box: UserBox };

/** A box in the app's convention, on a page 792 points tall, as the outside checker's region: points from the page's bottom-left corner. */
export const regionOf = ([x0, y0, x1, y1]: PointBox, page = 1): Region => ({ page, box: [x0, 792 - y1, x1, 792 - y0] });

/** The text a reader of the content stream reads just before and just after one place of a stand-in; white space alone is the page's start or end. */
type Place = { readonly before: string; readonly after: string };

type OracleCheck =
  | { readonly check: "absent"; readonly values: readonly string[] }
  | { readonly check: "kept"; readonly values: readonly string[] }
  | { readonly check: "drawings"; readonly boxes: readonly Region[] }
  | { readonly check: "glyphs-absent"; readonly regions: readonly Region[] }
  | { readonly check: "present"; readonly text: string }
  | { readonly check: "metadata" }
  | { readonly check: "covered"; readonly word: string }
  | { readonly check: "positions"; readonly words: readonly string[]; readonly exceptions?: readonly Region[] }
  | { readonly check: "stand-in"; readonly region: Region; readonly standIn: string }
  | { readonly check: "order"; readonly page: number; readonly standIn: string; readonly places: readonly Place[] }
  | { readonly check: "reads-as"; readonly region: Region; readonly text: string }
  | { readonly check: "field"; readonly name: string; readonly value: string }
  | { readonly check: "link"; readonly page: number; readonly address: string }
  | { readonly check: "pixels"; readonly region: UserBox; readonly mask?: boolean; readonly at?: UserBox }
  | { readonly check: "unchanged"; readonly at: UserBox }
  | { readonly check: "image-metadata" }
  | { readonly check: "structure" }
  | { readonly check: "text-exact"; readonly ranges: readonly { readonly at: readonly [number, number]; readonly put: string }[] }
  | { readonly check: "text-absent"; readonly values: readonly string[] }
  | { readonly check: "rendered"; readonly exceptions?: readonly Region[] };

const oracleProject = new URL("../oracle", import.meta.url).pathname;
const datasetProject = new URL("../../tools/dataset", import.meta.url).pathname;

/** Runs a Python tool with uv and throws `failure` with the tool's output if it exits non-zero. */
async function run(project: string, args: readonly string[], failure: string): Promise<void> {
  try {
    await promisify(execFile)("uv", ["run", "--project", project, "python", ...args], { cwd: project });
  } catch (error) {
    const output = error instanceof Error && "stdout" in error && "stderr" in error
      ? `${String(error.stdout)}${String(error.stderr)}`
      : String(error);
    throw new Error(`${failure}:\n${output}`);
  }
}

/** Runs the outside checker (tests/oracle) on an output file and throws its reasons if any check fails. */
export async function judge(input: string, output: string, checks: readonly OracleCheck[]): Promise<void> {
  await judgeListed(input, output, checks);
}

/** As `judge`, for checks read from tests/oracle/leak-vectors.json: the checker itself refuses a check it does not know. */
export async function judgeListed(input: string, output: string, checks: readonly unknown[]): Promise<void> {
  const spec = join(await mkdtemp(join(tmpdir(), "oracle-")), "spec.json");
  await writeFile(spec, JSON.stringify({ input, output, checks }));
  await run(oracleProject, ["-m", "oracle", spec], "The outside checker failed the output");
}

/** Runs the dataset validator (tools/dataset) on a ground-truth file and throws its problems if any. */
export async function validateTruth(path: string): Promise<void> {
  await run(datasetProject, ["validate.py", path], "The dataset validator rejected the file");
}
