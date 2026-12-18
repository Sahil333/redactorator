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
      if (change.type === "modelProgress") state = { is: "downloading", done: change.done, of: change.of };
    },
    inUse: () => false,
  });
  return { client, changes, reply: (reply: FetchReply) => answer(reply) };
}

// The bytes of a piece arriving, told up to four times a second, are kept out of the engine's
// state: a change of that state re-renders the whole app (docs/designs/model-stage.md, appendix D, D-11).
describe("the download client's progress", () => {
  test("a piece arriving is told to the progress's listeners and changes nothing in the engine's state", () => {
    const { client, changes, reply } = clientWithWorker();
    const told: unknown[] = [];
    client.subscribeProgress(() => told.push(client.progress()));
    client.download(false);
    const before = changes.length;

    reply({ type: "receiving", done: 3_000_000, of: 10_000_000 });
    reply({ type: "receiving", done: 5_000_000, of: 10_000_000 });

    expect(changes.length).toBe(before);
    expect(told).toEqual([
      { done: 3_000_000, of: 10_000_000 },
      { done: 5_000_000, of: 10_000_000 },
    ]);
  });

  test("a piece stored changes the engine's state and the progress; the end of the download clears the progress", () => {
    const { client, changes, reply } = clientWithWorker();
    client.download(false);

    reply({ type: "progress", done: 8_000_000, of: 10_000_000 });
    expect(changes.at(-1)).toEqual({ type: "modelProgress", done: 8_000_000, of: 10_000_000 });
    expect(client.progress()).toEqual({ done: 8_000_000, of: 10_000_000 });

    reply({ type: "failed", code: "fetch-failed", kept: { done: 8_000_000, of: 10_000_000 } });
    expect(client.progress()).toBeUndefined();
    // A piece told after the failure is not progress.
    reply({ type: "receiving", done: 9_000_000, of: 10_000_000 });
    expect(client.progress()).toBeUndefined();
  });

  test("a listener that stops is told nothing more", () => {
    const { client, reply } = clientWithWorker();
    let told = 0;
    const stop = client.subscribeProgress(() => (told += 1));
    client.download(false);
    reply({ type: "receiving", done: 1, of: 10 });
    stop();
    reply({ type: "receiving", done: 2, of: 10 });
    expect(told).toBe(1);
  });
});
