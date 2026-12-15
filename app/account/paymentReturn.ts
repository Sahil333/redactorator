import { useEffect, useEffectEvent, useState } from "react";
import type { Message } from "../Notifications";
import { lastDayPaid } from "./dates";
import type { Gate, RunningAccount } from "./state";

// Coming back from Razorpay (docs/designs/payments-razorpay.md, Technical Plan, section 2). The
// server sends the browser back to the app with `?payment=` and one word; the app reads it once,
// removes it from the address so a reload does not say it again, and says what happened: in the
// notification area, or on the pay page for a lapsed account.

const returns = ["paid", "confirming", "failed", "cancelled"] as const;
type PaymentReturn = (typeof returns)[number];

const isPaymentReturn = (value: unknown): value is PaymentReturn => returns.some((each) => each === value);

/** The way back from Razorpay that `search`, the address's query, names, if any. */
const paymentReturnIn = (search: string): PaymentReturn | undefined => {
  const word = new URLSearchParams(search).get("payment");
  return isPaymentReturn(word) ? word : undefined;
};

const confirmEvery = 30 * 1000;
const confirmFor = 10 * 60 * 1000;

/** What the app says of a way back: "unconfirmed" once 10 minutes have passed with the payment still not confirmed. */
export interface PaymentNotice {
  readonly kind: PaymentReturn | "unconfirmed";
  readonly text: string;
}

/** The sentence for a way back, for the account the app runs for now, if any. */
function noticeOf(returned: PaymentReturn, account: RunningAccount | undefined, timedOut: boolean): PaymentNotice {
  if (returned === "failed") return { kind: "failed", text: "Your payment did not go through. Try again, or pay another way." };
  if (returned === "cancelled") return { kind: "cancelled", text: "You left Razorpay's page before paying. Nothing was charged." };
  // A return the server found paid says so only once the app has the paid record to name its last
  // day; a payment that went through leaves a plan that renews.
  if (account?.state === "paid" && !account.willNotRenew) return { kind: "paid", text: `Your payment went through. Your plan is paid until the end of ${lastDayPaid(account.paidUntil)}, and then renews.` };
  if (timedOut) return { kind: "unconfirmed", text: "We could not confirm your payment yet. If you paid, your plan starts as soon as Razorpay confirms it; you don't need to pay again." };
  return { kind: "confirming", text: "Razorpay has not yet confirmed your payment. This can take a few minutes; the app checks again by itself." };
}

/** Whether a notice of `kind` stays put away once `dismissed` was: the same notice, and after a dismissed S9 its 10-minute sequel (owner, 2026-12-15). */
const putAway = (kind: PaymentNotice["kind"], dismissed: PaymentNotice["kind"] | undefined): boolean =>
  kind === dismissed || (kind === "unconfirmed" && dismissed === "confirming");

/**
 * The way back from Razorpay this page was opened with, read once, and what the app says of it
 * while the gate shows `gate`; undefined when it came with none or while the notice is put away.
 * While the payment is being confirmed, on the app or the pay page, `check` runs every 30 seconds
 * for at most 10 minutes, whether or not the notice was dismissed, so a payment confirmed after a
 * dismissal still turns the app paid and says so.
 */
export function usePaymentReturn(gate: Gate | undefined, check: () => Promise<void>) {
  const [returned] = useState(() => paymentReturnIn(location.search));
  const [since] = useState(Date.now);
  const [timedOut, setTimedOut] = useState(false);
  const [dismissed, setDismissed] = useState<PaymentNotice["kind"] | undefined>(undefined);
  const checkAgain = useEffectEvent(() => void check());
  const said = returned === undefined ? undefined : noticeOf(returned, gate?.page === "app" ? gate.account : undefined, timedOut);
  const notice = said === undefined || putAway(said.kind, dismissed) ? undefined : said;
  const confirming = said?.kind === "confirming" && (gate?.page === "app" || gate?.page === "lapsed");

  useEffect(() => {
    if (returned === undefined) return;
    const query = new URLSearchParams(location.search);
    query.delete("payment");
    history.replaceState(history.state, "", `${location.pathname}${query.size > 0 ? `?${query}` : ""}${location.hash}`);
  }, [returned]);

  useEffect(() => {
    if (!confirming) return;
    const every = setInterval(checkAgain, confirmEvery);
    const end = setTimeout(() => setTimedOut(true), Math.max(0, since + confirmFor - Date.now()));
    return () => {
      clearInterval(every);
      clearTimeout(end);
    };
  }, [confirming, since]);

  return { notice, dismiss: () => setDismissed(notice?.kind) };
}

/** The notice as a message of the notification area: a failure with "Try again" for a failed payment, the others notices; each stays until dismissed. */
export function paymentMessage(notice: PaymentNotice, { onTryAgain, onDismiss }: { readonly onTryAgain: () => void; readonly onDismiss: () => void }): Message {
  const failed = notice.kind === "failed";
  return {
    id: `payment-${notice.kind}`,
    tone: failed ? "failure" : "info",
    text: notice.text,
    staysOnOpening: true,
    ...(failed && { actions: [{ label: "Try again", disabled: false, onClick: onTryAgain }] }),
    onDismiss,
  };
}
