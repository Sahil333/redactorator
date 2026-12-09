import { isRunNumber, type RunNumber } from "../model/detection";
import { modelStageErrorCodes } from "../model/errors";
import { parseHit } from "../model/findings";
import { isPageIndex } from "../model/geometry";
import { isName, isOffset, isRecord, isText, parseAll } from "../model/guards";
import { isMarkType } from "../model/markTypes";
import type { KindId } from "../model/modelSpec";
import type { ModelReply, ModelRequest } from "./messages";

const parseKind = (value: unknown): KindId | undefined => (isText(value) && isMarkType(value) ? value : undefined);

const isChars = (value: unknown): value is readonly string[] => Array.isArray(value) && value.every(isText);

const isThreads = (value: unknown): value is number => isOffset(value) && value > 0;

export function parseModelRequest(data: unknown): ModelRequest | undefined {
  if (!isRecord(data) || !isRunNumber(data.run)) return undefined;
  const { run } = data;
  switch (data.type) {
    case "load": {
      const kinds = parseAll(data.kinds, parseKind);
      return kinds && { type: "load", run, kinds };
    }
    case "page":
      return isPageIndex(data.page) && isChars(data.chars) ? { type: "page", run, page: data.page, chars: data.chars } : undefined;
    default:
      return undefined;
  }
}

function parseFailed(run: RunNumber, { code: value, threads }: Record<string, unknown>): ModelReply | undefined {
  const code = modelStageErrorCodes.find((known) => known === value);
  if (code === undefined) return undefined;
  if (threads === undefined) return { type: "failed", run, code };
  return isThreads(threads) ? { type: "failed", run, code, threads } : undefined;
}

export function parseModelReply(data: unknown): ModelReply | undefined {
  if (!isRecord(data) || !isRunNumber(data.run)) return undefined;
  const { run } = data;
  switch (data.type) {
    case "ready":
      return isName(data.specId) && isThreads(data.threads) ? { type: "ready", run, specId: data.specId, threads: data.threads } : undefined;
    case "hits": {
      const hits = parseAll(data.hits, parseHit);
      return hits && isPageIndex(data.page) && isOffset(data.dropped) ? { type: "hits", run, page: data.page, hits, dropped: data.dropped } : undefined;
    }
    case "failed":
      return parseFailed(run, data);
    default:
      return undefined;
  }
}
