// The engine-side client for the download worker (docs/designs/model-stage.md, Technical Plan,
// section 11). It starts the worker once and keeps it, so the browser tests count its coverage as
// they count the other workers'. It sends the worker a step's name and nothing else.
import type { Result } from "../../api/errors";
import type { DownloadProgress } from "../../api/facade";
import type { ModelState } from "../../api/state";
import type { FetchErrorCode, FetchReply, FetchRequest } from "../../fetch-protocol/messages";
import { parseFetchReply } from "../../fetch-protocol/parse";
import type { DownloadErrorCode } from "../../model/errors";
import type { WorkerChannel } from "../ports";
import type { ModelChange } from "./slice";

// The engine's interface shows the download worker's codes as its own, so the two lists must be the
// same: a code added to one and not the other fails the typecheck here.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const sameCodes: Same<FetchErrorCode, DownloadErrorCode> = true;

export interface ModelStoreClient {
  /** Starts the download from where it stopped, recording the agreement first when `agree`; only from `absent` or `failed`. */
  download(agree: boolean): void;
  /** Deletes the stored model and the agreement; refused while the model downloads, or a run that has a model stage is going. */
  remove(): Result<void>;
  /**
   * Hashes every stored piece, after a model stage found the stored model incomplete or damaged.
   * Once a check finds every piece right, it is not asked again until the app is reloaded.
   */
  check(): void;
  /** The download's bytes done of all, counting a piece as it arrives; told apart from the engine's state (`ModelStore.progress`). */
  progress(): DownloadProgress | undefined;
  subscribeProgress(listener: () => void): () => void;
}

/** The client over the download worker `start` makes; it asks for the status at once. */
export function modelStoreClient(
  start: () => WorkerChannel,
  host: { state(): ModelState; dispatch(change: ModelChange): void; /** Whether a run that has a model stage is going. */ inUse(): boolean },
): ModelStoreClient {
  let channel: WorkerChannel | undefined;
  let bytesInAll = 0;
  let downloading = false;
  let allRight = false;
  let progress: DownloadProgress | undefined;
  const progressListeners = new Set<() => void>();

  function tell(next: DownloadProgress | undefined): void {
    progress = next;
    for (const listener of progressListeners) listener();
  }

  /** A worker that cannot start, dies or sends what cannot be read has failed the download; the next one starts a new worker. */
  function failed(): void {
    channel?.terminate();
    channel = undefined;
    downloading = false;
    tell(undefined);
    host.dispatch({ type: "modelFailed", code: "fetch-failed" });
  }

  function receive(reply: FetchReply): void {
    switch (reply.type) {
      case "status":
        bytesInAll = reply.bytesInAll;
        host.dispatch({ type: "modelStatus", stored: reply.stored, agreed: reply.agreed });
        return;
      case "progress":
        tell({ done: reply.done, of: reply.of });
        host.dispatch({ type: "modelProgress", done: reply.done, of: reply.of });
        return;
      // A piece arriving changes nothing in the engine's state, so nothing re-renders but what subscribes to it.
      case "receiving":
        if (downloading) tell({ done: reply.done, of: reply.of });
        return;
      case "ready":
        downloading = false;
        tell(undefined);
        host.dispatch({ type: "modelReady" });
        return;
      case "checked":
        allRight = reply.removed === 0;
        host.dispatch({ type: "modelChecked", removed: reply.removed });
        return;
      case "removed":
        host.dispatch({ type: "modelRemoved" });
        return;
      case "failed": {
        downloading = false;
        tell(undefined);
        host.dispatch({ ...reply, type: "modelFailed" });
        return;
      }
    }
  }

  function post(request: FetchRequest): void {
    if (channel === undefined) {
      try {
        channel = start();
      } catch {
        failed();
        return;
      }
      const started = channel;
      const ifCurrent = (then: () => void) => {
        if (channel === started) then();
      };
      started.onMessage((data) =>
        ifCurrent(() => {
          const reply = parseFetchReply(data);
          if (reply === undefined) failed();
          else receive(reply);
        }),
      );
      started.onMessageError(() => ifCurrent(failed));
      started.onError(() => ifCurrent(failed));
    }
    channel.post(request);
  }

  post({ type: "status" });

  return {
    download(agree) {
      const { is } = host.state();
      if (downloading || (is !== "absent" && is !== "failed")) return;
      downloading = true;
      host.dispatch({ type: "modelProgress", done: 0, of: bytesInAll });
      if (agree) post({ type: "agree" });
      post({ type: "download" });
    },
    remove() {
      if (host.state().is === "downloading" || host.inUse()) return { ok: false, error: { code: "model-in-use" } };
      post({ type: "remove" });
      return { ok: true, value: undefined };
    },
    check() {
      if (!allRight) post({ type: "check" });
    },
    progress: () => progress,
    subscribeProgress(listener) {
      progressListeners.add(listener);
      return () => progressListeners.delete(listener);
    },
  };
}
