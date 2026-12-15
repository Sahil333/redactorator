import { grace } from "./client";

/** A day as the app writes dates: "14 January 2027", in the browser's own time zone. */
export const dateOf = (seconds: number): string => new Date(seconds * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

/**
 * The last day paid for: the day of paid-until minus one second, since a paid period ends at
 * midnight IST, as the next day begins (docs/designs/payments-razorpay.md, Q13). A grant, which ends
 * at the last second of its day, keeps its own day.
 */
export const lastDayPaid = (paidUntil: number): string => dateOf(paidUntil - 1);

export const graceDays = grace / (24 * 60 * 60);

/** A plan that will not renew, paid until `paidUntil` (docs/designs/payments-razorpay.md, S3 beside where files are added, S21 in "Your plan"). */
export const planEnds = (paidUntil: number): string =>
  `Your plan is paid until the end of ${lastDayPaid(paidUntil)}. You lose access to your projects ${graceDays} days after the plan ends.`;
