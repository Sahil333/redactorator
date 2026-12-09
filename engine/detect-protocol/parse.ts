import { isRunNumber, packOrder, type PackId } from "../model/detection";
import { parseHit } from "../model/findings";
import { isPageIndex } from "../model/geometry";
import { isOffset, isRecord, isText, parseAll } from "../model/guards";
import type { DetectReply, DetectRequest, LoadedPack } from "./messages";

// The parser of a hit is shared with the model protocol, so it lives in the model zone.
export { parseHit } from "../model/findings";

const packIdOf = (value: unknown): PackId | undefined => packOrder.find((id) => id === value);

const isChars = (value: unknown): value is readonly string[] => Array.isArray(value) && value.every(isText);

export function parseDetectRequest(data: unknown): DetectRequest | undefined {
  if (!isRecord(data) || !isRunNumber(data.run)) return undefined;
  const { run } = data;
  switch (data.type) {
    case "load": {
      const packs = parseAll(data.packs, packIdOf);
      return packs && { type: "load", run, packs };
    }
    case "page":
      return isPageIndex(data.page) && isChars(data.chars) ? { type: "page", run, page: data.page, chars: data.chars } : undefined;
    default:
      return undefined;
  }
}

export function parseLoadedPack(value: unknown): LoadedPack | undefined {
  if (!isRecord(value)) return undefined;
  const id = packIdOf(value.id);
  return id !== undefined && isText(value.version) && /^[0-9a-f]{12}$/.test(value.version) ? { id, version: value.version } : undefined;
}

export function parseDetectReply(data: unknown): DetectReply | undefined {
  if (!isRecord(data) || !isRunNumber(data.run)) return undefined;
  const { run } = data;
  switch (data.type) {
    case "ready": {
      const packs = parseAll(data.packs, parseLoadedPack);
      return packs && { type: "ready", run, packs };
    }
    case "hits": {
      const hits = parseAll(data.hits, parseHit);
      return hits && isPageIndex(data.page) && isOffset(data.errors) ? { type: "hits", run, page: data.page, hits, errors: data.errors } : undefined;
    }
    case "failed":
      return data.code === "recognizer-failed" ? { type: "failed", run, code: data.code } : undefined;
    default:
      return undefined;
  }
}
