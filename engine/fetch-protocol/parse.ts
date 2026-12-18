// Parsers for the download worker's messages and for `model-files.json`, each from unknown data.
// This zone imports nothing, so its small checks of unknown data are its own.
import { fetchErrorCodes, type FetchReply, type FetchRequest, type KeptBytes, type ListedPiece, type ModelFiles } from "./messages";

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0;

const isName = (value: unknown): value is string => typeof value === "string" && value !== "";

const isHash = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);

/** Each element of `value` parsed, or undefined when it is not a list or one element fails. */
function parseAll<T>(value: unknown, parse: (element: unknown) => T | undefined): T[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const parsed: T[] = [];
  for (const element of value) {
    const one = parse(element);
    if (one === undefined) return undefined;
    parsed.push(one);
  }
  return parsed;
}

const requests: readonly FetchRequest["type"][] = ["status", "agree", "download", "check", "remove"];

export function parseFetchRequest(data: unknown): FetchRequest | undefined {
  if (!isRecord(data)) return undefined;
  const type = requests.find((known) => known === data.type);
  return type === undefined ? undefined : { type };
}

const isKept = (value: unknown): value is KeptBytes =>
  isRecord(value) && isCount(value.done) && isCount(value.of) && value.done <= value.of;

function parseFailed({ code: value, status, kept }: Readonly<Record<string, unknown>>): FetchReply | undefined {
  const code = fetchErrorCodes.find((known) => known === value);
  if (code === undefined || (status !== undefined && !isCount(status)) || (kept !== undefined && !isKept(kept))) return undefined;
  return { type: "failed", code, ...(status === undefined ? {} : { status }), ...(kept === undefined ? {} : { kept: { done: kept.done, of: kept.of } }) };
}

export function parseFetchReply(data: unknown): FetchReply | undefined {
  if (!isRecord(data)) return undefined;
  switch (data.type) {
    case "status":
      return typeof data.stored === "boolean" && typeof data.agreed === "boolean" && isCount(data.bytesInAll)
        ? { type: "status", stored: data.stored, agreed: data.agreed, bytesInAll: data.bytesInAll }
        : undefined;
    case "progress":
    case "receiving":
      return isCount(data.done) && isCount(data.of) ? { type: data.type, done: data.done, of: data.of } : undefined;
    case "ready":
      return { type: "ready" };
    case "checked":
      return isCount(data.removed) ? { type: "checked", removed: data.removed } : undefined;
    case "removed":
      return { type: "removed" };
    case "failed":
      return parseFailed(data);
    default:
      return undefined;
  }
}

/** A stored path under `folder`: relative, with no `..` segment. */
const isStoredPath = (value: unknown, folder: string): value is string =>
  typeof value === "string" && value.startsWith(`${folder}/`) && !value.split("/").includes("..");

function parsePiece(value: unknown, folder: string): ListedPiece | undefined {
  if (!isRecord(value)) return undefined;
  const { address, size, sha256, path } = value;
  return isName(address) && isCount(size) && size > 0 && isHash(sha256) && isStoredPath(path, folder) ? { address, size, sha256, path } : undefined;
}

export function parseModelFiles(data: unknown): ModelFiles | undefined {
  if (!isRecord(data) || !isCount(data.stallSeconds) || data.stallSeconds === 0 || !isName(data.folder) || data.folder.includes("/")) return undefined;
  const { stallSeconds, folder, agreed } = data;
  if (!isStoredPath(agreed, folder)) return undefined;
  const files = parseAll(data.files, (file) => {
    if (!isRecord(file) || !isStoredPath(file.marker, folder)) return undefined;
    const pieces = parseAll(file.pieces, (piece) => parsePiece(piece, folder));
    return pieces && { marker: file.marker, pieces };
  });
  return files && { stallSeconds, folder, agreed, files };
}
