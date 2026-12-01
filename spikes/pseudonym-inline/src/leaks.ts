// The leak entries this spike runs: those of tests/oracle/leak-vectors.json with a text mark of a
// type other than Redacted that Redact does not refuse. Each is prepared as the app prepares a file
// (the engine's prepareDocument), and its mark is the drag over its select box.
import { readFileSync } from "node:fs";
import type { Box } from "../../../engine/model/geometry";
import { prepareDocument } from "../../../engine/pdf/prepare";

interface Vector {
  id: string;
  fixture: string;
  markType: string | null;
  expect: unknown;
  value: string | null;
  mark: { page: number; select?: [number, number, number, number] } | null;
}

export interface LeakInput {
  readonly id: string;
  readonly fixture: string;
  readonly prepared: Uint8Array;
  readonly page: number;
  /** The mark's box in MuPDF's page space (origin top left). */
  readonly select: Box;
  readonly standIn: string;
}

const CODES: Record<string, string> = { Person: "PERSON", "Financial account": "ACCOUNT" };

export function leakInputs(repo: string): LeakInput[] {
  const vectors = JSON.parse(readFileSync(`${repo}/tests/oracle/leak-vectors.json`, "utf8")) as Vector[];
  return vectors
    .filter((vector) => vector.mark?.select !== undefined && vector.markType !== null && vector.markType !== "Redacted" && vector.expect === "clean")
    .map((vector) => {
      const bytes = readFileSync(`${repo}/${vector.fixture}`);
      const prepared = prepareDocument(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
      if ("code" in prepared) throw new Error(`${vector.id}: preparation refused it (${prepared.code})`);
      const page = (vector.mark?.page ?? 1) - 1;
      // The e2e test drags from one corner of this box to the other on the drawn page.
      const [x0, y0, x1, y1] = vector.mark?.select ?? [0, 0, 0, 0];
      return {
        id: vector.id,
        fixture: vector.fixture,
        prepared: prepared.preparedBytes,
        page,
        select: { x0, y0, x1, y1 } as Box,
        standIn: `${CODES[vector.markType ?? ""] ?? "VALUE"}_1`,
      };
    });
}
