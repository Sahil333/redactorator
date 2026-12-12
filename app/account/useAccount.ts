import { useCallback, useEffect, useRef, useState } from "react";
import { browserAllowance } from "./allowance";
import { checkIn, signOut as endSession } from "./client";
import { nextGate, refusalIn, replacesApp, sameGate, type Gate } from "./state";

const hour = 60 * 60 * 1000;

/** The app's step that closes the open project, writing its unsaved changes; false when they could not be written. */
export type LeaveStep = () => Promise<boolean>;

/**
 * The account gate's state: a check-in at start, when the browser comes back online and once an
 * hour. A page or another account that replaces the running app waits for the app's leave step,
 * and is not shown while that step fails; the next check-in tries again. The account's allowance,
 * which the engine draws on, reads the account shown and updates a free account's number left.
 */
export function useAccount() {
  // A sign-in the server refused and sent back here starts on its page.
  const [gate, setGate] = useState<Gate | undefined>(() => refusalIn(location.search));
  // What is shown now, read by check-ins that end while another runs.
  const shown = useRef<Gate | undefined>(gate);
  const leaveStep = useRef<LeaveStep | undefined>(undefined);
  // Counts sign-outs, so a check-in that started before one cannot bring the app back after it.
  const signOuts = useRef(0);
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
    ),
  );

  const leftApp = useCallback(async () => shown.current?.page !== "app" || (await (leaveStep.current?.() ?? Promise.resolve(true))), []);

  const show = useCallback(
    async (next: Gate) => {
      if (sameGate(shown.current, next)) return;
      if (replacesApp(shown.current, next) && !(await leftApp())) return;
      shown.current = next;
      setGate(next);
    },
    [leftApp],
  );

  const check = useCallback(async () => {
    const before = signOuts.current;
    const answer = await checkIn();
    if (signOuts.current === before) await show(nextGate(shown.current, answer, navigator.onLine));
  }, [show]);

  useEffect(() => {
    // The address forgets the refusal, so a reload does not show it again.
    if (refusalIn(location.search) !== undefined) history.replaceState(history.state, "", `${location.pathname}${location.hash}`);
  }, []);

  useEffect(() => {
    const again = () => void check();
    again();
    addEventListener("online", again);
    const hourly = setInterval(again, hour);
    return () => {
      removeEventListener("online", again);
      clearInterval(hourly);
    };
  }, [check]);

  // The page shows before the server answers, so nothing can be opened and changed while it is asked.
  const signOut = useCallback(async () => {
    if (!(await leftApp())) return;
    signOuts.current += 1;
    shown.current = { page: "signed-out" };
    setGate(shown.current);
    await endSession();
  }, [leftApp]);

  const setLeaveStep = useCallback((step: LeaveStep | undefined) => {
    leaveStep.current = step;
  }, []);

  return { gate, check, signOut, setLeaveStep, allowance };
}
