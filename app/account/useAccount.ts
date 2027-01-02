import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { finishDeletion } from "../../engine/host-browser/visitorFolder";
import { forgetFolder } from "../projectsFolder";
import { loadNewVersion } from "../serviceWorker";
import { browserAllowance } from "./allowance";
import { checkIn, secondsNow, sendTour, signOut as endSession, signOutPending, type CheckIn, type TourState } from "./client";
import { claimsIn, forgetRecord, keepRecord, keptRecord, verified } from "./record";
import { fromKept, nextGate, refusalIn, replacesApp, sameGate, withRemaining, withTour, type Gate, type RunningAccount } from "./state";
import { countStep } from "./steps";
import { keepVisitorsTour, visitorsTour } from "./tourKept";
import { asVisitor, noteSignedIn, visitorAdded, visitorHere } from "./visitor";

const minute = 60 * 1000;
const hour = 60 * minute;

/**
 * Why the app is left: "away" when a page or somebody else's app takes its place; "trip" when the
 * browser goes to payment or Google, or loads a new release, and will come back; "sign-out" when the
 * person signs out; "sign-in" when a visitor is about to sign in, and may yet stay. The app's step
 * closes the open project, writing its unsaved changes, or for "sign-in" only writes them; false
 * when they could not be written.
 */
export type LeaveStep = (why: "away" | "trip" | "sign-out" | "sign-in") => Promise<boolean>;

/** Whether the visitor's app is what the gate shows. */
const isVisiting = (gate: Gate | undefined): boolean => gate?.page === "app" && gate.user.state === "visitor";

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

/** Counts that a person who added documents as a visitor signed in. Nothing waits for it. */
async function countSignedIn(): Promise<void> {
  if (await visitorAdded()) countStep("visitor-signed-in");
}

/**
 * What this browser knows after `answer`, while the gate shows `current`: the kept record's account,
 * and how many documents a visitor may still add. `letGo` lets go of the visitor's lock, which is
 * taken before looking whether someone has signed in; undefined when there was no need to look.
 */
async function knownHere(current: Gate | undefined, answer: CheckIn) {
  const runsApp = current?.page === "app";
  // A running app keeps its own record; only a browser that is not yet running the app reads the kept one.
  const kept = answer === "no-answer" && !runsApp ? await keptAccount() : undefined;
  const mayVisit = answer === "signed-out" || (answer === "no-answer" && (!runsApp || isVisiting(current)));
  if (!mayVisit) return { kept, visitor: undefined, letGo: undefined };
  const letGo = await asVisitor();
  return { kept, visitor: await visitorHere(), letGo };
}

/**
 * This tab's hold on the visitor's lock. The function it returns is called once the next page shows,
 * with what lets go of a share just taken, if one was: one share is kept while the visitor's app
 * shows, and every other is let go.
 */
function useVisitorLock() {
  const held = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    // However the page is left, Chrome may keep it for the Back button, and a lock it held with it.
    const letGo = () => {
      held.current?.();
      held.current = undefined;
    };
    addEventListener("pagehide", letGo);
    return () => removeEventListener("pagehide", letGo);
  }, []);
  return useCallback((taken: (() => void) | undefined, visiting: boolean) => {
    const earlier = held.current;
    held.current = visiting ? (taken ?? earlier) : undefined;
    for (const share of [taken, earlier]) if (share !== held.current) share?.();
  }, []);
}

/** The ways of leaving the app that `shown` runs, each of which first takes the app's leave step. */
function useLeaving(shown: RefObject<Gate | undefined>) {
  const leaveStep = useRef<LeaveStep | undefined>(undefined);
  const setLeaveStep = useCallback((step: LeaveStep | undefined) => {
    leaveStep.current = step;
  }, []);

  /** Takes the leave step of the app, if it runs; false when its changes could not be saved. */
  const leftApp = useCallback(async (why: Parameters<LeaveStep>[0]) => shown.current?.page !== "app" || (await (leaveStep.current?.(why) ?? Promise.resolve(true))), [shown]);

  /** Goes to `address`, payment's or Google's, once the open project is saved and closed; whether the page is being left. */
  const leaveFor = useCallback(
    async (address: string) => {
      const left = await leftApp("trip");
      if (left) location.assign(address);
      return left;
    },
    [leftApp],
  );

  /** Saves a visitor's open project, which stays open, before they sign in; false when it could not be saved. */
  const saveForSignIn = useCallback(() => leftApp("sign-in"), [leftApp]);

  /** Loads the new release once the open project is saved and closed. */
  const leaveForUpdate = useCallback(async () => {
    if (await leftApp("trip")) await loadNewVersion();
  }, [leftApp]);

  return { leftApp, setLeaveStep, leaveFor, saveForSignIn, leaveForUpdate };
}

/**
 * The account gate's state: a check-in at start, when the browser comes back online, once an
 * hour, and when the record the app runs from passes its good-until, which is looked at once a
 * minute. A page or another account that replaces the running app waits for the app's leave step,
 * and is not shown while that step fails; the next check-in tries again. Where nobody has signed in
 * the gate shows the visitor's app, and holds the visitor's lock while it does
 * (docs/designs/try-before-sign-in.md, sections 2 and 5). The allowance, which the engine draws on,
 * reads whom the app runs for, updates the number left, and checks in at once when the server turns
 * a claim away.
 */
export function useAccount() {
  // A sign-in the server refused, or a trip to payment that failed, starts on its page, which shows
  // only once the browser turns out to be no visitor's.
  const [refused] = useState(() => refusalIn(location.search));
  const [gate, setGate] = useState<Gate | undefined>(undefined);
  // What is shown now, read by check-ins that end while another runs.
  const shown = useRef<Gate | undefined>(refused);
  // Counts sign-outs, so a check-in that started before one cannot bring the app back after it.
  const signOuts = useRef(0);
  const keepLock = useVisitorLock();
  const { leftApp, ...leaving } = useLeaving(shown);

  const show = useCallback(
    async (next: Gate) => {
      if (sameGate(shown.current, next)) return setGate(shown.current);
      if (replacesApp(shown.current, next) && !(await leftApp("away"))) return;
      shown.current = next;
      setGate(next);
    },
    [leftApp],
  );

  /** Checks in and shows what follows; the answer, or "no-answer" for one whose record the app cannot use. */
  const check = useCallback(async (): Promise<CheckIn> => {
    const before = signOuts.current;
    // A sign-out cut short, as by a reload, has not yet forgotten the record.
    if (signOutPending()) await forgetRecord();
    const answer = await checkIn();
    if (typeof answer === "object") {
      void countSignedIn();
      await noteSignedIn(answer.id);
    }
    await finishDeletion();
    if (signOuts.current !== before) return answer;
    await keepOrForget(answer);
    const { kept, visitor, letGo } = await knownHere(shown.current, answer);
    const next = nextGate(shown.current, answer, { online: navigator.onLine, now: secondsNow(), kept, visitor, visitorsTour: visitorsTour() });
    if (signOuts.current === before) await show(next);
    keepLock(letGo, isVisiting(shown.current));
    return typeof answer === "object" && isVisiting(next) ? "no-answer" : answer;
  }, [show, keepLock]);

  const [allowance] = useState(() =>
    browserAllowance(
      () => (shown.current?.page === "app" ? shown.current.user : undefined),
      (of, remaining) => {
        shown.current = withRemaining(shown.current, of, remaining);
        setGate(shown.current);
      },
      () => void check(),
    ),
  );

  useEffect(() => {
    if (refused === undefined) return;
    // The address forgets the refusal, so a reload does not show it again.
    history.replaceState(history.state, "", `${location.pathname}${location.hash}`);
    // A visitor reads of it in the sign-in dialog, over their app.
    void visitorHere().then((left) => {
      if (typeof left !== "number") setGate(shown.current);
    });
  }, [refused]);

  useEffect(() => {
    const again = () => void check();
    again();
    addEventListener("online", again);
    const hourly = setInterval(again, hour);
    const ended = setInterval(() => {
      if (shown.current?.page === "app" && shown.current.user.state !== "visitor" && secondsNow() > shown.current.user.goodUntil) again();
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
    const running = shown.current?.page === "app" && shown.current.user.state !== "visitor" ? shown.current.user.id : undefined;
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

  /** Forgets why a visitor's sign-in with Google failed, once they close the dialog that says it. */
  const forgetRefusal = useCallback(() => {
    if (shown.current?.page !== "app" || shown.current.refusal === undefined) return;
    shown.current = { page: "app", user: shown.current.user };
    setGate(shown.current);
  }, []);

  /** Leaves a page the person reads and goes back to the app, as the server's answer has it. */
  const backToApp = useCallback(async () => {
    shown.current = undefined;
    await check();
  }, [check]);

  /** Records the user's answer to the tour's offer, or that they hid the tour button, here at once, and an account's on the server or a visitor's in the browser; a hidden button stays hidden. */
  const setTour = (tour: Exclude<TourState, "new">) => {
    // A hidden tour button stays hidden here as on the server, which keeps it so whatever is sent.
    shown.current = withTour(shown.current, tour);
    setGate(shown.current);
    if (isVisiting(shown.current)) keepVisitorsTour(tour);
    else void sendTour(tour);
  };

  return { gate, check, backToApp, ...leaving, forgetRefusal, signOut, setTour, allowance };
}
