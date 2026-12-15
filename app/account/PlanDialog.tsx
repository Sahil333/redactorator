import { useEffect, useEffectEvent, useId, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { AskDialog } from "../AskDialog";
import { keepFocus } from "../dialogFocus";
import { useSignedIn } from "./AccountGate";
import { cancelPlan, checkoutAddress, grace, invoiceAddress, noServer, paymentMethodAddress, plan as readPlan, rupeesOnly, secondsNow, type Plan, type PlanPayment } from "./client";
import { dateOf, graceDays, lastDayPaid, planEnds } from "./dates";
import type { RunningAccount } from "./state";
import { TripLink } from "./TripLink";

// "Your plan" (docs/designs/payments-razorpay.md, Technical Plan, section 5): Razorpay has no portal,
// so the app shows the plan's state, the way to change how one pays or to cancel, or to pay again,
// and the payments made. Its sentences are the design's S20 to S31 and S33, word for word.

type Paid = Extract<RunningAccount, { readonly state: "paid" }>;

/** Why a cancel did not happen, as the panel says it (S31, S29). */
type Refusal = "payment-unavailable" | "no-answer";

const refusalTexts = {
  "payment-unavailable": "We can't reach our payment provider. Your plan is unchanged. Try again shortly.",
  "no-answer": noServer,
} as const satisfies Record<Refusal, string>;

/** The plan's state from the record alone: a failed charge (S22), a plan that ends (S21), or one that renews (S20). */
function stateOf({ paidUntil, chargeFailed, willNotRenew }: Paid, now: number): string {
  if (now > paidUntil && chargeFailed) return `Your last payment failed. Change how you pay before ${dateOf(paidUntil + grace)}.`;
  if (willNotRenew) return planEnds(paidUntil);
  return `Your plan is paid until the end of ${lastDayPaid(paidUntil)}, and then renews.`;
}

/** An amount in the currency's smallest unit, as "₹1,299.00". */
const amountOf = ({ amount, currency }: PlanPayment): string => new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(amount / 100);

const button = "rounded-md border border-rule px-3 py-1.5 hover:bg-paper-sunk";

/** With nothing live, as after a cancel or on a grant: the way to pay, and in what one pays (S25, S33). */
const payForThePlan = (
  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
    <TripLink address={checkoutAddress} className={button}>
      Pay for the plan
    </TripLink>
    <span className="text-ink-muted">{rupeesOnly}</span>
  </div>
);

/** While a subscription is live: change how one pays, in a new tab, or cancel (S23, S24). */
function LiveActions({ newTab, cancelRef, onCancel }: { readonly newTab: string; readonly cancelRef: RefObject<HTMLButtonElement | null>; readonly onCancel: () => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      <a href={paymentMethodAddress} target="_blank" rel="noopener noreferrer" aria-describedby={newTab} className={button}>
        Change how you pay
      </a>
      <button ref={cancelRef} type="button" onClick={onCancel} className={button}>
        Cancel plan
      </button>
    </div>
  );
}

/** The payments, newest first, each with its invoice (S26 to S28). */
function Payments({ payments, newTab }: { readonly payments: readonly PlanPayment[]; readonly newTab: string }) {
  return (
    <>
      <h3 className="font-semibold">Payments</h3>
      {payments.length === 0 ? (
        <p className="text-ink-muted">No payments yet.</p>
      ) : (
        <ul className="flex max-h-60 flex-col gap-1 overflow-y-auto">
          {payments.map((payment) => (
            <li key={payment.invoice} className="flex flex-wrap items-baseline gap-x-2">
              <span>
                {dateOf(payment.paidAt)}: {amountOf(payment)}, for {dateOf(payment.from)} to {lastDayPaid(payment.until)}
              </span>
              {payment.refunded ? (
                <>
                  {" "}
                  <span className="text-ink-muted">Refunded</span>
                </>
              ) : null}{" "}
              <a href={invoiceAddress(payment.invoice)} target="_blank" rel="noopener noreferrer" aria-describedby={newTab} className="underline hover:text-ink">
                Invoice
              </a>
            </li>
          ))}
        </ul>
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
 * Cancels the plan once the question is answered: on success the gate checks in for the new record,
 * says so in the notification area, and `close` closes the panel; otherwise what went wrong, for the
 * panel to say. A session that ended, or an account that lapsed, is the gate's to show.
 */
function useCancel(close: () => void) {
  const { checkIn, sayCancelled } = useSignedIn();
  const [refusal, setRefusal] = useState<Refusal | undefined>(undefined);
  const cancelling = useRef(false);
  async function cancel() {
    if (cancelling.current) return;
    cancelling.current = true;
    try {
      const outcome = await cancelPlan();
      if (outcome === "cancelled" || outcome === "turned-away") await checkIn();
      if (outcome === "cancelled") {
        sayCancelled();
        close();
      } else if (outcome !== "turned-away") setRefusal(outcome);
    } finally {
      cancelling.current = false;
    }
  }
  return { refusal, cancel };
}

/** The plan as the server read it: none until it answers, and a turned-away answer left to the gate, which checks in. */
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
  return plan;
}

/** What the panel shows under the plan's state, once the server has answered: the actions, what went wrong with a cancel, and the payments; or that it gave no answer (S29). */
function PlanBody({ plan, refusal, newTab, cancelRef, onCancel }: {
  readonly plan: Plan | "no-answer" | undefined;
  readonly refusal: Refusal | undefined;
  readonly newTab: string;
  readonly cancelRef: RefObject<HTMLButtonElement | null>;
  readonly onCancel: () => void;
}) {
  if (plan === undefined) return null;
  if (plan === "no-answer") return <p role="alert">{noServer}</p>;
  return (
    <>
      {plan.live ? <LiveActions newTab={newTab} cancelRef={cancelRef} onCancel={onCancel} /> : payForThePlan}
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
 * and `onClose` runs once it is closed, so focus can go back to the page behind it.
 */
export function PlanDialog({ account, onClose }: { readonly account: Paid; readonly onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const stateId = useId();
  const newTab = useId();
  const plan = usePlan();
  const [asking, setAsking] = useState(false);
  const { refusal, cancel } = useCancel(() => dialogRef.current?.close());

  useEffect(() => {
    dialogRef.current?.showModal();
    closeRef.current?.focus();
  }, []);

  /** Puts the cancel question away, and gives focus back to "Cancel plan" once the panel is no longer behind a modal. */
  function stopAsking() {
    flushSync(() => setAsking(false));
    cancelRef.current?.focus();
  }

  return (
    <>
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        aria-describedby={stateId}
        onClose={onClose}
        onKeyDown={(event) => keepFocus(event, "a[href], button:enabled")}
        className="m-auto w-[36rem] max-w-[calc(100vw-2rem)] rounded-lg border border-rule bg-paper-raised p-5 text-ink shadow-[0_8px_32px_rgb(31_27_22/0.24)] backdrop:bg-ink/30"
      >
        <div className="flex flex-col gap-3">
          <h2 id={titleId} className="font-display text-lg font-semibold">
            Your plan
          </h2>
          <p id={stateId}>{stateOf(account, secondsNow())}</p>
          <PlanBody plan={plan} refusal={refusal} newTab={newTab} cancelRef={cancelRef} onCancel={() => setAsking(true)} />
          <span id={newTab} hidden>
            Opens in a new tab
          </span>
          <div className="flex justify-end">
            <button ref={closeRef} type="button" onClick={() => dialogRef.current?.close()} className={button}>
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
            void cancel();
          }}
          onKeep={stopAsking}
        />
      ) : null}
    </>
  );
}
