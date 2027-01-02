import { useEffect, useId, useState } from "react";
import { visitorLimitText } from "../errors";
import { plural } from "../marks";
import { useSignedIn } from "./AccountGate";
import { freeDocuments, grace, paymentMethodAddress, secondsNow } from "./client";
import { dateOf, planEnds } from "./dates";
import { MoreDocuments } from "./MoreDocuments";
import type { RunningAccount, User } from "./state";
import { visitorDocuments } from "./visitor";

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
            Change payment method
          </a>{" "}
          before {lock}
        </p>
        <span id={newTab} hidden>
          Opens in a new tab
        </span>
      </>
    );
  if (willNotRenew && paidUntil - now <= grace) return <p className={className}>{planEnds(paidUntil)}</p>;
  if (now >= paidUntil + renewalLeeway) return <p className={className}>We can't confirm your renewal. Connect before {lock} to keep working.</p>;
  return null;
}

/** How many documents a free account or a visitor may still add. */
function leftText({ state, remaining }: Exclude<User, { readonly state: "paid" }>): string {
  if (state === "free") return remaining > 0 ? `${plural(remaining, "free document")} left.` : `You have used your ${freeDocuments} free documents.`;
  if (remaining === visitorDocuments) return visitorLimitText;
  return remaining > 0 ? `You can add ${plural(remaining, "more document")}.` : `You have added your ${visitorDocuments} documents.`;
}

/**
 * Beside where files are added: for a free account or a visitor, how many documents they may still
 * add, with the way to add more once none are left; for a paid account, a warning in the 7 days
 * before it locks.
 */
export function PlanNotice({ className }: { readonly className: string }) {
  const { user } = useSignedIn();
  if (user.state === "paid") return <PaidWarning account={user} className={className} />;
  return (
    <p className={className}>
      {leftText(user)}
      {user.remaining === 0 && (
        <>
          {" "}
          <MoreDocuments className={link} />
        </>
      )}
    </p>
  );
}
