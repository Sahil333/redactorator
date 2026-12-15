import { useEffect, useId, useState } from "react";
import { plural } from "../marks";
import { useSignedIn } from "./AccountGate";
import { checkoutAddress, freeDocuments, grace, paymentMethodAddress, rupeesOnly, secondsNow } from "./client";
import { dateOf, lastDayPaid } from "./dates";
import type { RunningAccount } from "./state";
import { TripLink } from "./TripLink";

const link = "underline hover:text-ink";

/**
 * How long after paid-until a renewal may still be completing before the app says it cannot confirm
 * it: a UPI renewal completes by 9 PM IST on the debit day or the next, an eMandate in one to two days
 * (docs/designs/payments-razorpay.md, Q12, E48).
 */
const renewalLeeway = 2 * 24 * 60 * 60;

/** The time in seconds since 1970, read again once a minute, so a warning appears when its day comes with the app open. */
function useMinute(): number {
  const [now, setNow] = useState(secondsNow);
  useEffect(() => {
    const every = setInterval(() => setNow(secondsNow()), 60 * 1000);
    return () => clearInterval(every);
  }, []);
  return now;
}

type Paid = Extract<RunningAccount, { readonly state: "paid" }>;

/**
 * A paid account's warning, from its record alone, so it is the same online and offline
 * (docs/designs/accounts-and-offline.md, Technical Plan, section 5); none while its plan is in hand.
 */
function PaidWarning({ account, className }: { readonly account: Paid; readonly className: string }) {
  const now = useMinute();
  const newTab = useId();
  const { paidUntil, chargeFailed, willNotRenew } = account;
  const lock = dateOf(paidUntil + grace);
  // Razorpay's page opens in a new tab, so the app's tab stays as it was; a screen reader is told so, outside the sentence.
  if (now > paidUntil && chargeFailed)
    return (
      <>
        <p className={className}>
          Your payment failed.{" "}
          <a href={paymentMethodAddress} target="_blank" rel="noopener noreferrer" aria-describedby={newTab} className={link}>
            Change how you pay
          </a>{" "}
          before {lock}
        </p>
        <span id={newTab} hidden>
          Opens in a new tab
        </span>
      </>
    );
  if (willNotRenew && paidUntil - now <= grace)
    return (
      <p className={className}>
        Your plan is paid until the end of {lastDayPaid(paidUntil)}. You lose access to your projects {grace / (24 * 60 * 60)} days after the plan ends.
      </p>
    );
  if (now >= paidUntil + renewalLeeway) return <p className={className}>We can't confirm your renewal. Connect before {lock} to keep working.</p>;
  return null;
}

/**
 * Beside where files are added: for a free account, how many documents it may still add, with a
 * way to pay once none are left and in what one pays; for a paid account, a warning in the 7 days
 * before it locks.
 */
export function PlanNotice({ className }: { readonly className: string }) {
  const { account } = useSignedIn();
  if (account.state === "paid") return <PaidWarning account={account} className={className} />;
  if (account.remaining > 0) return <p className={className}>{plural(account.remaining, "free document")} left.</p>;
  return (
    <p className={className}>
      You have used your {freeDocuments} free documents.{" "}
      <TripLink address={checkoutAddress} className={link}>
        Upgrade
      </TripLink>{" "}
      <span className="block">{rupeesOnly}</span>
    </p>
  );
}
