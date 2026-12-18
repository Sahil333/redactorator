import { describe, expect, test } from "vitest";
import type { ModelState } from "../../api/state";
import type { FetchReply } from "../../fetch-protocol/messages";
import type { WorkerChannel } from "../ports";
import { modelStoreClient } from "./client";
import type { ModelChange } from "./slice";

/** A client over a download worker the test answers for, and every change it made to the engine's state. */
function clientWithWorker() {
  let answer: (data: unknown) => void = () => undefined;
  const channel: WorkerChannel = {
    post: () => undefined,
    onMessage: (listener) => {
      answer = listener;
    },
    onMessageError: () => undefined,
    onError: () => undefined,
    terminate: () => undefined,
  };
  const changes: ModelChange[] = [];
  let state: ModelState = { is: "absent", agreed: true };
  const client = modelStoreClient(() => channel, {
    state: () => state,
    dispatch: (change) => {
      changes.push(change);
      if (change.type === "modelDownloading") state = { is: "downloading" };
    },
    inUse: () => false,
  });
  const reply = (message: FetchReply) => answer(message);
  reply({ type: "status", stored: false, agreed: true, bytesInAll: 10_000_000 });
  return { client, changes, reply };
}

// The download's bytes are kept out of the engine's state, whose every change re-renders the whole
// app: it changes as the download starts, ends or fails, and never as bytes arrive
// (docs/designs/model-stage.md, appendix D, D-11).
describe("the download client's progress", () => {
  test("progress is told to the progress's listeners and changes nothing in the engine's state", () => {
    const { client, changes, reply } = clientWithWorker();
    const told: unknown[] = [];
    client.subscribeProgress(() => told.push(client.progress()));

    client.download(false);
    reply({ type: "progress", done: 3_000_000, of: 10_000_000 });
    reply({ type: "progress", done: 8_000_000, of: 10_000_000 });

    expect(changes.slice(1)).toEqual([{ type: "modelDownloading" }]);
    expect(told).toEqual([
      { done: 0, of: 10_000_000 },
      { done: 3_000_000, of: 10_000_000 },
      { done: 8_000_000, of: 10_000_000 },
    ]);
  });

  test("the end of the download changes the engine's state once and clears the progress", () => {
    const { client, changes, reply } = clientWithWorker();
    client.download(false);
    reply({ type: "progress", done: 10_000_000, of: 10_000_000 });

    reply({ type: "ready" });

    expect(changes.slice(1)).toEqual([{ type: "modelDownloading" }, { type: "modelReady" }]);
    expect(client.progress()).toBeUndefined();
  });

  test("a failure clears the progress, and progress told after it is not taken", () => {
    const { client, reply } = clientWithWorker();
    client.download(false);
    reply({ type: "progress", done: 8_000_000, of: 10_000_000 });

    reply({ type: "failed", code: "fetch-failed", kept: { done: 8_000_000, of: 10_000_000 } });
    expect(client.progress()).toBeUndefined();
    reply({ type: "progress", done: 9_000_000, of: 10_000_000 });
    expect(client.progress()).toBeUndefined();
  });

  test("a listener that stops is told nothing more", () => {
    const { client, reply } = clientWithWorker();
    let told = 0;
    const stop = client.subscribeProgress(() => (told += 1));
    client.download(false);
    stop();
    reply({ type: "progress", done: 2, of: 10 });
    expect(told).toBe(1);
  });
});
