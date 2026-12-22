import { useEffect, useEffectEvent, useId, useRef, useState, useTransition, type RefObject, type SyntheticEvent } from "react";
import { flushSync } from "react-dom";
import { AskDialog } from "../AskDialog";
import { keepFocus } from "../dialogFocus";
import { InfoHint } from "../InfoHint";
import { Spinner } from "../Spinner";
import { useSignedIn } from "./AccountGate";
import { cancelPlan, checkoutAddress, grace, invoiceAddress, noServer, paymentMethodAddress, plan as readPlan, secondsNow, type Plan, type PlanPayment } from "./client";
import { dateOf, firstDayAfter, graceDays, lastDayPaid, planEnds } from "./dates";
import type { RunningAccount } from "./state";
import { TripLink } from "./TripLink";

// "Your plan" (docs/designs/payments-razorpay.md, Technical Plan, section 5): Razorpay has no portal,
// so the app shows the plan's state, the way to change how one pays or to cancel, or to pay again,
// and the payments made. Its sentences are the design's S20 to S31 and S35, word for word.

type Paid = Extract<RunningAccount, { readonly state: "paid" }>;

/** Why a cancel did not happen, as the panel says it (S31, S29). */
type Refusal = "payment-unavailable" | "no-answer";

const refusalTexts = {
  "payment-unavailable": "We can't reach our payment provider. Your plan is unchanged. Try again shortly.",
  "no-answer": noServer,
} as const satisfies Record<Refusal, string>;

/** The plan's state from the record alone: a failed charge (S22), a plan that ends (S21), or one that renews (S20). */
function stateOf({ paidUntil, chargeFailed, willNotRenew }: Paid, now: number): string {
  if (now > paidUntil && chargeFailed) return `Your last payment failed. Change payment method before ${dateOf(paidUntil + grace)}.`;
  if (willNotRenew) return planEnds(paidUntil);
  return `Your plan is paid until the end of ${lastDayPaid(paidUntil)}, and then renews.`;
}

/** An amount in the currency's smallest unit, as "₹1,299.00". */
const amountOf = ({ amount, currency }: PlanPayment): string => new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(amount / 100);

const button = "rounded-md border border-rule px-3 py-1.5 hover:bg-paper-sunk aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:hover:bg-transparent";

/**
 * How far ahead a new plan may start here: Razorpay refuses a start 10 years or more ahead (E64), so
 * a grant longer than 9 years leaves nothing to pay for yet (owner, 2026-12-15).
 */
const latestStart = 9 * 365 * 24 * 60 * 60;

/** A link that cannot be used now: shown, said to be disabled, and doing nothing. */
const disabledLink = (label: string) => (
  <span role="link" aria-disabled="true" className={button}>
    {label}
  </span>
);

/**
 * With nothing live, as after a cancel or on a grant: the way to pay again, "Resubscribe" for an
 * account that has paid before and "Subscribe" for one that never has, as on a grant alone (S25;
 * owner, 2026-12-16). While paid time remains the new plan starts when it ends and Razorpay takes ₹5
 * now, which the "i" beside it says (S35); for a grant too long for Razorpay to start a plan after
 * it, the way to pay is disabled.
 */
function PayAgain({ paidUntil, now, paidBefore }: { readonly paidUntil: number; readonly now: number; readonly paidBefore: boolean }) {
  const label = paidBefore ? "Resubscribe" : "Subscribe";
  const tooFar = paidUntil > now + latestStart;
  return (
    <div className="flex items-center gap-1.5">
      {tooFar ? (
        disabledLink(label)
      ) : (
        <TripLink address={checkoutAddress} className={button}>
          {label}
        </TripLink>
      )}
      {paidUntil > now && !tooFar ? <InfoHint text={`Your new plan starts on ${firstDayAfter(paidUntil)}. Razorpay takes ₹5 now to confirm how you pay, and returns it.`} /> : null}
    </div>
  );
}

/**
 * While a subscription is live: change how one pays, in a new tab, or cancel (S23, S24). While a
 * cancel waits for our server, both are disabled and "Cancel plan" turns, busy (owner, 2026-12-15).
 */
function LiveActions({ newTab, cancelRef, cancelling, onCancel }: {
  readonly newTab: string;
  readonly cancelRef: RefObject<HTMLButtonElement | null>;
  readonly cancelling: boolean;
  readonly onCancel: () => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {cancelling ? (
        disabledLink("Change payment method")
      ) : (
        <a href={paymentMethodAddress} target="_blank" rel="noopener noreferrer" aria-describedby={newTab} className={button}>
          Change payment method
        </a>
      )}
      {/* Disabled by aria-disabled, not disabled, so focus stays on it while it waits. */}
      <button
        ref={cancelRef}
        type="button"
        aria-disabled={cancelling}
        aria-busy={cancelling}
        onClick={cancelling ? undefined : onCancel}
        className={`${button} inline-flex items-center gap-2`}
      >
        {cancelling ? <Spinner /> : null}
        Cancel plan
      </button>
    </div>
  );
}

const cell = "px-3 py-2 text-left font-normal";

/**
 * The payments, newest first, as a table in a card (S26 to S28; owner, 2026-12-16): the day paid,
 * the amount, whether it is paid or was refunded, and its invoice. The table scrolls within the
 * panel when the rows are many or the window narrow; its header row stays in view.
 */
function Payments({ payments, newTab }: { readonly payments: readonly PlanPayment[]; readonly newTab: string }) {
  const headingId = useId();
  return (
    <>
      <h3 id={headingId} className="font-semibold">
        Payments
      </h3>
      {payments.length === 0 ? (
        <p className="text-ink-muted">No payments yet.</p>
      ) : (
        <div className="max-h-60 overflow-auto rounded-md border border-rule">
          <table aria-labelledby={headingId} className="w-full border-collapse whitespace-nowrap">
            <thead className="sticky top-0 bg-paper-sunk text-ink-muted">
              <tr>
                <th scope="col" className={cell}>
                  Date
                </th>
                <th scope="col" className={`${cell} text-right`}>
                  Total
                </th>
                <th scope="col" className={cell}>
                  Status
                </th>
                <th scope="col" className={cell}>
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {payments.map((payment) => (
                <tr key={payment.invoice}>
                  <td className="px-3 py-2">{dateOf(payment.paidAt)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{amountOf(payment)}</td>
                  <td className="px-3 py-2">{payment.refunded ? "Refunded" : "Paid"}</td>
                  <td className="px-3 py-2">
                    <a href={invoiceAddress(payment.invoice)} target="_blank" rel="noopener noreferrer" aria-describedby={newTab} className="underline hover:text-ink">
                      Invoice
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/** The cancel question (S30), with "Keep plan" focused. */
function CancelQuestion({ paidUntil, onCancel, onKeep }: { readonly paidUntil: number; readonly onCancel: () => void; readonly onKeep: () => void }) {
  return (
    <AskDialog title="Cancel your plan?" action="Cancel plan" decline="Keep plan" onAgree={onCancel} onCancel={onKeep}>
      <p>
        Nothing more will be charged. You can use the app until the end of {lastDayPaid(paidUntil)}. Your projects lock {graceDays} days after that, on {dateOf(paidUntil + grace)}, unless you
        pay again.
      </p>
    </AskDialog>
  );
}

/**
 * Cancels the plan once the question is answered, while the panel waits, open, for our server's
 * answer: on success the gate checks in for the new record and says so in the notification area,
 * and `cancelled` shows the plan with nothing live; otherwise what went wrong, for the panel to say.
 * A session that ended, or an account that lapsed, is the gate's to show.
 */
function useCancel(cancelled: () => void) {
  const { checkIn, sayCancelled } = useSignedIn();
  const [refusal, setRefusal] = useState<Refusal | undefined>(undefined);
  const [cancelling, startCancelling] = useTransition();
  const cancel = () =>
    startCancelling(async () => {
      setRefusal(undefined);
      const outcome = await cancelPlan();
      if (outcome === "cancelled" || outcome === "turned-away") await checkIn();
      if (outcome === "cancelled") {
        sayCancelled();
        cancelled();
      } else if (outcome !== "turned-away") setRefusal(outcome);
    });
  return { refusal, cancelling, cancel };
}

/**
 * The plan as the server read it: none until it answers, and a turned-away answer left to the gate,
 * which checks in. Once cancelled, nothing is live, and the payments are as they were.
 */
function usePlan() {
  const { checkIn } = useSignedIn();
  const [plan, setPlan] = useState<Plan | "no-answer" | undefined>(undefined);
  const turnedAway = useEffectEvent(() => void checkIn());
  useEffect(() => {
    let open = true;
    void readPlan().then((read) => {
      if (!open) return;
      if (read === "turned-away") turnedAway();
      else setPlan(read);
    });
    return () => {
      open = false;
    };
  }, []);
  const nothingLive = () => setPlan((read) => (read === undefined || read === "no-answer" ? read : { ...read, live: false }));
  return { plan, nothingLive };
}

/** What the panel shows under the plan's state, once the server has answered: the actions, what went wrong with a cancel, and the payments; or that it gave no answer (S29). */
function PlanBody({ plan, paidUntil, refusal, newTab, cancelRef, cancelling, onCancel }: {
  readonly plan: Plan | "no-answer" | undefined;
  readonly paidUntil: number;
  readonly refusal: Refusal | undefined;
  readonly newTab: string;
  readonly cancelRef: RefObject<HTMLButtonElement | null>;
  readonly cancelling: boolean;
  readonly onCancel: () => void;
}) {
  if (plan === undefined) return null;
  if (plan === "no-answer") return <p role="alert">{noServer}</p>;
  return (
    <>
      {plan.live ? <LiveActions newTab={newTab} cancelRef={cancelRef} cancelling={cancelling} onCancel={onCancel} /> : <PayAgain paidUntil={paidUntil} now={secondsNow()} paidBefore={plan.payments.length > 0} />}
      {refusal === undefined ? null : (
        <p role="alert" className="rounded-md border border-mark/40 bg-fail-wash px-3 py-2">
          {refusalTexts[refusal]}
        </p>
      )}
      <Payments payments={plan.payments} newTab={newTab} />
    </>
  );
}

/**
 * The panel "Manage plan" opens, over the page it was opened on. It reads the plan from the server
 * once; with no answer it says so in place of the actions and payments. Razorpay's pages open in a
 * new tab, which a screen reader is told, and leave the app as it was. Escape or Close closes it,
 * and `onClose` runs once it is closed, so focus can go back to the page behind it; while a cancel
 * waits for our server it cannot be closed, so its outcome is always seen.
 */
export function PlanDialog({ account, onClose }: { readonly account: Paid; readonly onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const stateId = useId();
  const newTab = useId();
  const { plan, nothingLive } = usePlan();
  const [asking, setAsking] = useState(false);
  const { refusal, cancelling, cancel } = useCancel(() => {
    // "Cancel plan" goes with the live subscription; focus goes to what stays.
    flushSync(nothingLive);
    closeRef.current?.focus();
  });

  useEffect(() => {
    dialogRef.current?.showModal();
    closeRef.current?.focus();
  }, []);

  /** Puts the cancel question away, and gives focus back to "Cancel plan" once the panel is no longer behind a modal. */
  function stopAsking() {
    flushSync(() => setAsking(false));
    cancelRef.current?.focus();
  }

  /**
   * Escape asks to close the panel; while a cancel waits it stays. Both the key and the dialog's
   * `cancel` are held: Chrome may close a dialog on a second Escape without a `cancel` it can stop.
   */
  function holdWhileCancelling(event: SyntheticEvent) {
    if (cancelling) event.preventDefault();
  }

  return (
    <>
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        aria-describedby={stateId}
        onCancel={holdWhileCancelling}
        onClose={onClose}
        onKeyDown={(event) => {
          if (event.key === "Escape") holdWhileCancelling(event);
          keepFocus(event, "a[href], button:enabled");
        }}
        className="m-auto w-[36rem] max-w-[calc(100vw-2rem)] rounded-lg border border-rule bg-paper-raised p-5 text-ink shadow-[0_8px_32px_rgb(31_27_22/0.24)] backdrop:bg-scrim/30"
      >
        <div className="flex flex-col gap-3">
          <h2 id={titleId} className="font-display text-lg font-semibold">
            Your plan
          </h2>
          <p id={stateId}>{stateOf(account, secondsNow())}</p>
          <PlanBody plan={plan} paidUntil={account.paidUntil} refusal={refusal} newTab={newTab} cancelRef={cancelRef} cancelling={cancelling} onCancel={() => setAsking(true)} />
          <span id={newTab} hidden>
            Opens in a new tab
          </span>
          <div className="flex justify-end">
            <button ref={closeRef} type="button" aria-disabled={cancelling} onClick={cancelling ? undefined : () => dialogRef.current?.close()} className={button}>
              Close
            </button>
          </div>
        </div>
      </dialog>
      {asking ? (
        <CancelQuestion
          paidUntil={account.paidUntil}
          onCancel={() => {
            stopAsking();
            cancel();
          }}
          onKeep={stopAsking}
        />
      ) : null}
    </>
  );
}
