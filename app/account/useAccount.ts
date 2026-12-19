import { useCallback, useEffect, useRef, useState } from "react";
import { forgetFolder } from "../projectsFolder";
import { loadNewVersion } from "../serviceWorker";
import { browserAllowance } from "./allowance";
import { checkIn, secondsNow, sendTour, signOut as endSession, signOutPending, type CheckIn, type TourState } from "./client";
import { claimsIn, forgetRecord, keepRecord, keptRecord, verified } from "./record";
import { fromKept, nextGate, refusalIn, replacesApp, sameGate, type Gate, type RunningAccount } from "./state";

const minute = 60 * 1000;
const hour = 60 * minute;

/**
 * Why the app is left: "away" when a page or another account takes its place; "trip" when the
 * browser goes to payment, or loads a new release, and will come back; "sign-out" when the person
 * signs out. The app's step closes the open project, writing its unsaved changes; false when they
 * could not be written.
 */
export type LeaveStep = (why: "away" | "trip" | "sign-out") => Promise<boolean>;

/** The account of the record kept in this browser, once its signature checks; undefined when there is none or it does not check. */
async function keptAccount(): Promise<RunningAccount | undefined> {
  const kept = await keptRecord();
  const claims = kept === undefined ? undefined : await verified(kept.record);
  return claims === undefined || kept === undefined ? undefined : fromKept(claims, kept);
}

/** The account the kept record names, read without checking its signature: only to forget what this browser keeps for it. */
async function keptAccountId() {
  const kept = await keptRecord();
  return kept === undefined ? undefined : claimsIn(kept.record)?.sub;
}

/**
 * Keeps the record of a free or paid answer, if it is a record of that account in that state, and
 * forgets any record on a lapsed one; a 401, an update or no answer keeps the record there is.
 */
async function keepOrForget(answer: CheckIn): Promise<void> {
  if (answer === "signed-out" || answer === "update" || answer === "no-answer") return;
  if (answer.state === "lapsed") return forgetRecord();
  const claims = claimsIn(answer.record);
  if (claims?.sub === answer.id && claims.state === answer.state) await keepRecord({ record: answer.record, email: answer.email, remaining: answer.state === "free" ? answer.remaining : undefined });
}

/**
 * The account gate's state: a check-in at start, when the browser comes back online, once an
 * hour, and when the record the app runs from passes its good-until, which is looked at once a
 * minute. A page or another account that replaces the running app waits for the app's leave step,
 * and is not shown while that step fails; the next check-in tries again. The account's allowance,
 * which the engine draws on, reads the account shown, updates a free account's number left, and
 * checks in at once when the server turns a claim away.
 */
export function useAccount() {
  // A sign-in the server refused, or a trip to payment that failed, starts on its page.
  const [gate, setGate] = useState<Gate | undefined>(() => refusalIn(location.search));
  // What is shown now, read by check-ins that end while another runs.
  const shown = useRef<Gate | undefined>(gate);
  const leaveStep = useRef<LeaveStep | undefined>(undefined);
  // Counts sign-outs, so a check-in that started before one cannot bring the app back after it.
  const signOuts = useRef(0);

  const leftApp = useCallback(async (why: Parameters<LeaveStep>[0]) => shown.current?.page !== "app" || (await (leaveStep.current?.(why) ?? Promise.resolve(true))), []);

  const show = useCallback(
    async (next: Gate) => {
      if (sameGate(shown.current, next)) return;
      if (replacesApp(shown.current, next) && !(await leftApp("away"))) return;
      shown.current = next;
      setGate(next);
    },
    [leftApp],
  );

  const check = useCallback(async () => {
    const before = signOuts.current;
    // A sign-out cut short, as by a reload, has not yet forgotten the record.
    if (signOutPending()) await forgetRecord();
    const answer = await checkIn();
    if (signOuts.current !== before) return;
    await keepOrForget(answer);
    // A running app keeps its own record; only a browser that is not yet running the app reads the kept one.
    const kept = answer === "no-answer" && shown.current?.page !== "app" ? await keptAccount() : undefined;
    if (signOuts.current === before) await show(nextGate(shown.current, answer, { online: navigator.onLine, now: secondsNow(), kept }));
  }, [show]);

  const [allowance] = useState(() =>
    browserAllowance(
      () => (shown.current?.page === "app" ? shown.current.account : undefined),
      (of, remaining) => {
        const current = shown.current;
        // A claim that ends after another account came in says nothing of that one.
        if (current?.page !== "app" || current.account.state !== "free" || current.account.id !== of) return;
        shown.current = { page: "app", account: { ...current.account, remaining } };
        setGate(shown.current);
      },
      () => void check(),
    ),
  );

  useEffect(() => {
    // The address forgets the refusal, so a reload does not show it again.
    if (refusalIn(location.search) !== undefined) history.replaceState(history.state, "", `${location.pathname}${location.hash}`);
  }, []);

  useEffect(() => {
    const again = () => void check();
    again();
    addEventListener("online", again);
    const hourly = setInterval(again, hour);
    const ended = setInterval(() => {
      if (shown.current?.page === "app" && secondsNow() > shown.current.account.goodUntil) again();
    }, minute);
    return () => {
      removeEventListener("online", again);
      clearInterval(hourly);
      clearInterval(ended);
    };
  }, [check]);

  // The page shows before the server answers, so nothing can be opened and changed while it is asked.
  const signOut = useCallback(async () => {
    if (!(await leftApp("sign-out"))) return;
    const running = shown.current?.page === "app" ? shown.current.account.id : undefined;
    signOuts.current += 1;
    shown.current = { page: "signed-out" };
    setGate(shown.current);
    // Sent first: a reload while the rest runs still finds the sign-out waiting.
    const answered = endSession();
    const signedIn = running ?? (await keptAccountId());
    await forgetRecord();
    // Signed out with no connection, on what may be a shared computer, the folder this account picked is forgotten here too.
    if (!(await answered) && signedIn !== undefined) await forgetFolder(signedIn);
  }, [leftApp]);

  /** Goes to `address`, payment's, once the open project is saved and closed. */
  const leaveFor = useCallback(
    async (address: string) => {
      if (await leftApp("trip")) location.assign(address);
    },
    [leftApp],
  );

  /** Loads the new release once the open project is saved and closed. */
  const leaveForUpdate = useCallback(async () => {
    if (await leftApp("trip")) await loadNewVersion();
  }, [leftApp]);

  /** Leaves a page the person reads and goes back to the app, as the server's answer has it. */
  const backToApp = useCallback(async () => {
    shown.current = undefined;
    await check();
  }, [check]);

  /** Records the account's answer to the tour's offer, or that it hid the tour button, here at once and on the server; a hidden button stays hidden. */
  const setTour = useCallback((tour: Exclude<TourState, "new">) => {
    const current = shown.current;
    if (current?.page !== "app" || current.account.tour === "hidden") return;
    shown.current = { page: "app", account: { ...current.account, tour } };
    setGate(shown.current);
    void sendTour(tour);
  }, []);

  const setLeaveStep = useCallback((step: LeaveStep | undefined) => {
    leaveStep.current = step;
  }, []);

  return { gate, check, backToApp, leaveFor, leaveForUpdate, signOut, setLeaveStep, setTour, allowance };
}
