import { useEffect, useState } from "react";
import { plural } from "../marks";
import { useSignedIn } from "./AccountGate";
import { checkoutAddress, freeDocuments, portalAddress } from "./client";
import type { RunningAccount } from "./state";
import { TripLink } from "./TripLink";

const day = 24 * 60 * 60;
const grace = 7 * day;
const link = "underline hover:text-ink";

const secondsNow = () => Math.floor(Date.now() / 1000);

/** The time in seconds since 1970, read again once a minute, so a warning appears when its day comes with the app open. */
function useMinute(): number {
  const [now, setNow] = useState(secondsNow);
  useEffect(() => {
    const every = setInterval(() => setNow(secondsNow()), 60 * 1000);
    return () => clearInterval(every);
  }, []);
  return now;
}

const dateOf = (seconds: number) => new Date(seconds * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

type Paid = Extract<RunningAccount, { readonly state: "paid" }>;

/**
 * A paid account's warning, from its record alone, so it is the same online and offline
 * (docs/designs/accounts-and-offline.md, Technical Plan, section 5); none while its plan is in hand.
 */
function PaidWarning({ account, className }: { readonly account: Paid; readonly className: string }) {
  const now = useMinute();
  const { paidUntil, chargeFailed, willNotRenew } = account;
  const lock = dateOf(paidUntil + grace);
  if (now > paidUntil && chargeFailed)
    return (
      <p className={className}>
        Your payment failed.{" "}
        <TripLink address={portalAddress} className={link}>
          Update your card
        </TripLink>{" "}
        before {lock}
      </p>
    );
  if (willNotRenew && paidUntil - now <= grace)
    return (
      <p className={className}>
        Your plan ends on {dateOf(paidUntil)}; your projects lock on {lock}
      </p>
    );
  if (now > paidUntil) return <p className={className}>We can't confirm your renewal. Connect before {lock} to keep working.</p>;
  return null;
}

/**
 * Beside where files are added: for a free account, how many documents it may still add and that
 * removing one gives nothing back, with a way to pay once none are left; for a paid account, a
 * warning in the 7 days before it locks.
 */
export function PlanNotice({ className }: { readonly className: string }) {
  const { account } = useSignedIn();
  if (account.state === "paid") return <PaidWarning account={account} className={className} />;
  if (account.remaining > 0) return <p className={className}>{plural(account.remaining, "free document")} left. Each file you add uses one, and removing it won't give it back.</p>;
  return (
    <p className={className}>
      You have used your {freeDocuments} free documents.{" "}
      <TripLink address={checkoutAddress} className={link}>
        Upgrade
      </TripLink>
    </p>
  );
}
