import type { Refusal } from "../../engine/api/errors";
import type { User } from "./state";

// The one place that sends a step count (docs/designs/try-before-sign-in.md, section 6): totals
// only, never who, and nothing of a document.

/** The steps of a visitor's that are counted: the server's (server/funnel.ts), which the app may not import; a browser test compares the two. */
export const steps = ["visitor-opened", "visitor-added", "visitor-downloaded", "visitor-limit", "visitor-signed-in"] as const;
type Step = (typeof steps)[number];

const sentKey = "visitor-steps-sent";
const offKey = "usage-data-off";

/** Whether usage data may be sent: until the person turns it off, signed in or not, which the browser keeps apart from the projects' settings. */
export const countsOn = (): boolean => localStorage.getItem(offKey) === null;

export function setCountsOn(on: boolean): void {
  if (on) localStorage.removeItem(offKey);
  else localStorage.setItem(offKey, "1");
}

/** Notes `step` as sent; false when it was before, or cannot be noted. */
function noteSent(step: Step): boolean {
  try {
    const sent = localStorage.getItem(sentKey)?.split(" ") ?? [];
    if (sent.includes(step)) return false;
    localStorage.setItem(sentKey, [...sent, step].join(" "));
    return true;
  } catch {
    return false;
  }
}

/**
 * Tells the server that `step` happened for the first time in this browser, unless the counts are
 * off. It is noted before it is sent, so one that fails is lost and never sent again.
 */
export function countStep(step: Step): void {
  if (!countsOn() || !noteSent(step)) return;
  void fetch("/api/v1/steps", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ step }),
    credentials: "omit",
    keepalive: true,
    cache: "no-store",
    referrerPolicy: "no-referrer",
  }).catch(() => undefined);
}

/** Counts that a visitor met the limit, when it is among the reasons in `refused`. */
export function countLimit(user: User, refused: readonly Pick<Refusal, "error">[]): void {
  if (user.state === "visitor" && refused.some(({ error }) => error.code === "free-limit" || error.code === "import-over-limit")) countStep("visitor-limit");
}
