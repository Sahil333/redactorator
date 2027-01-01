import type { AllowancePort } from "../../engine/api/facade";
import { claim as send, type Granted } from "./client";
import type { User } from "./state";
import { countStep } from "./steps";
import { claimHere } from "./visitor";

const tries = 3;
const apart = 1000;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The claim, sent again a second after each try that got no answer, 3 tries in all; an answer that turns it away is not tried again. */
async function claimWithTries(ids: readonly string[], allOrNothing: boolean): Promise<Granted | "turned-away" | "no-answer"> {
  for (let tried = 1; ; tried++) {
    const answer = await send(ids, allOrNothing);
    if (answer !== "no-answer" || tried === tries) return answer;
    await pause(apart);
  }
}

/**
 * The user's allowance for the engine (docs/designs/accounts-and-offline.md, section 8). A paid
 * account's is unlimited, and its claim grants every id with no call. A free account's budget is
 * the number left as the server last said it; its claim asks the server, and gives the server's
 * new number, with the id of the account it claimed for, to `onRemaining`. A free account running
 * from its stored record cannot be counted, so its claim gets no answer, with no call. A claim the
 * server turns away, as for a session that ended or an account that lapsed, grants nothing and
 * calls `onTurnedAway`, which checks in so the gate shows why. A visitor's documents are counted in
 * the browser, with no call (docs/designs/try-before-sign-in.md, section 3), but for the step that says the first was added. `user` is whom the app
 * runs for now, if anyone. While `granting`'s `add` runs, as the tour adds its demo letter
 * (docs/designs/walkthrough.md, section 4), every id is granted with no call, and nothing is counted.
 */
export function browserAllowance(
  user: () => User | undefined,
  onRemaining: (of: User["id"], remaining: number) => void,
  onTurnedAway: () => void,
): AllowancePort & { readonly granting: <T>(add: () => Promise<T>) => Promise<T> } {
  let free = false;
  return {
    budget() {
      const now = user();
      if (now === undefined) return 0;
      return now.state === "paid" || free ? "unlimited" : now.remaining;
    },
    async claim(ids, allOrNothing) {
      const now = user();
      if (now?.state === "paid" || free) return ids;
      if (now === undefined || (now.state === "free" && now.fromRecord)) return "unreachable";
      const answer = await (now.state === "visitor" ? claimHere(ids, allOrNothing) : claimWithTries(ids, allOrNothing));
      if (answer === "no-answer") return "unreachable";
      if (answer === "turned-away") {
        onTurnedAway();
        return [];
      }
      if (now.state === "visitor" && answer.granted.length > 0) countStep("visitor-added");
      onRemaining(now.id, answer.remaining);
      const granted = new Set(answer.granted);
      return ids.filter((id) => granted.has(id));
    },
    async granting(add) {
      free = true;
      try {
        return await add();
      } finally {
        free = false;
      }
    },
  };
}
