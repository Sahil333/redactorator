import { createContext, use, useCallback, useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { AskDialog } from "../AskDialog";
import { occurrenceOf, type Message } from "../Notifications";
import { fromSavedCopy, loadNewVersion, lookForNewVersion, registerWorker, useNewVersionReady } from "../serviceWorker";
import { checkoutAddress } from "./client";
import { lastDayPaid } from "./dates";
import { GatePage } from "./GatePage";
import { paymentMessage, usePaymentReturn } from "./paymentReturn";
import type { RunningAccount } from "./state";
import { useAccount, type LeaveStep } from "./useAccount";

interface SignedIn {
  readonly account: RunningAccount;
  /** The account's allowance of documents, which the engine draws on, and what the tour adds with no claim. */
  readonly allowance: ReturnType<typeof useAccount>["allowance"];
  /** Records the account's answer to the tour's offer, or that it hid the tour button. */
  readonly setTour: ReturnType<typeof useAccount>["setTour"];
  readonly signOut: () => void;
  /** Goes to `address`, for payment, after asking when a restore's results would be lost. */
  readonly leaveFor: (address: string) => void;
  /** Loads the new release, after asking when a restore's results would be lost. */
  readonly loadNewVersion: () => void;
  readonly setLeaveStep: (step: LeaveStep | undefined) => void;
  /** Says whether a restore tab is open, whose results are held in memory only. */
  readonly setRestoreOpen: (open: boolean) => void;
  /** Checks in now, as after the plan was cancelled, so the app runs from the server's new record. */
  readonly checkIn: () => Promise<void>;
  /** Says in the notification area that the plan is cancelled, until it is dismissed. */
  readonly sayCancelled: () => void;
  /** What the app says of payment, for the notification area, until dismissed: the way back from Razorpay, and a cancel. */
  readonly paymentMessages: readonly Message[];
}

const SignedInContext = createContext<SignedIn | undefined>(undefined);

/** Asks before the app is left while a restore's results, which nothing saves, are open. */
function LeaveRestoreDialog({ onLeave, onCancel }: { readonly onLeave: () => void; readonly onCancel: () => void }) {
  return (
    <AskDialog title="Leave without your restored results?" action="Leave" onAgree={onLeave} onCancel={onCancel}>
      <p>Restored results are kept only while this page is open. Download any you need first.</p>
    </AskDialog>
  );
}

type Running = Pick<ReturnType<typeof useAccount>, "allowance" | "leaveFor" | "leaveForUpdate" | "signOut" | "setLeaveStep" | "setTour">;

/** The notice after "Cancel plan" (docs/designs/payments-razorpay.md, S34), naming the last day paid from the record the check-in brought; each cancel a new one. */
function cancelledMessage(account: RunningAccount, cancel: object | undefined, onDismiss: () => void): readonly Message[] {
  if (cancel === undefined || account.state !== "paid") return [];
  return [{ id: occurrenceOf(cancel), tone: "info", text: `Your plan is cancelled. It is paid until the end of ${lastDayPaid(account.paidUntil)}.`, staysOnOpening: true, onDismiss }];
}

/**
 * The app for one account, and what lives only while it shows: whether a restore tab is open, the
 * question asked before leaving one, and the notice of a cancel. A page in its place drops them. The
 * service worker is registered here, once an account is let in, so a visitor who never signs in gets none.
 */
function SignedInApp({ account, running, check, payment, children }: {
  readonly account: RunningAccount;
  readonly running: Running;
  readonly check: () => Promise<void>;
  readonly payment: ReturnType<typeof usePaymentReturn>;
  readonly children: ReactNode;
}) {
  const { allowance, leaveFor, leaveForUpdate, signOut, setLeaveStep, setTour } = running;
  useEffect(registerWorker, []);
  // The cancel whose notice shows, until it is dismissed.
  const [cancel, setCancel] = useState<object | undefined>(undefined);
  const restoreOpen = useRef(false);
  // What to do once the person agrees to leave a restore's results behind.
  const [asking, setAsking] = useState<(() => void) | undefined>(undefined);
  const setRestoreOpen = useCallback((open: boolean) => {
    restoreOpen.current = open;
  }, []);
  const afterAsking = (go: () => void) => (restoreOpen.current ? setAsking(() => go) : go());
  const goTo = (address: string) => afterAsking(() => void leaveFor(address));
  const signedIn: SignedIn = {
    account,
    allowance,
    setTour,
    signOut: () => afterAsking(() => void signOut()),
    leaveFor: goTo,
    loadNewVersion: () => afterAsking(() => void leaveForUpdate()),
    setLeaveStep,
    setRestoreOpen,
    checkIn: check,
    sayCancelled: () => setCancel({}),
    paymentMessages: [
      ...(payment.notice === undefined ? [] : [paymentMessage(payment.notice, { onTryAgain: () => goTo(checkoutAddress), onDismiss: payment.dismiss })]),
      ...cancelledMessage(account, cancel, () => setCancel(undefined)),
    ],
  };
  return (
    <SignedInContext value={signedIn}>
      {children}
      {asking !== undefined && (
        <LeaveRestoreDialog
          onLeave={() => {
            setAsking(undefined);
            asking();
          }}
          onCancel={() => setAsking(undefined)}
        />
      )}
    </SignedInContext>
  );
}

/**
 * The page for a copy of the app whose calls the server has retired: it loads the new release as
 * soon as the worker has it, which reloads the page only once that release is in control. A tab
 * not running from a saved copy gets the new release by reloading, which the page asks for.
 */
function UpdatePage(props: Omit<ComponentProps<typeof GatePage>, "gate">) {
  const ready = useNewVersionReady();
  useEffect(() => {
    if (!fromSavedCopy()) return;
    void lookForNewVersion();
    // The release may not be in place yet when the server first answers that this copy is retired.
    const again = setInterval(() => void lookForNewVersion(), 60 * 1000);
    return () => clearInterval(again);
  }, []);
  useEffect(() => {
    if (ready) void loadNewVersion();
  }, [ready]);
  return <GatePage gate={{ page: "update" }} {...props} />;
}

/**
 * Runs before the app: it shows the app only for an account that may use it, and otherwise the
 * page for the account's state. No store is opened until it lets the app in.
 */
export function AccountGate({ children }: { readonly children: ReactNode }) {
  const { gate, check, backToApp, ...running } = useAccount();
  const payment = usePaymentReturn(gate, check);
  if (gate === undefined) return null;
  const actions = { onRetry: check, onBack: () => void backToApp(), onSignOut: () => void running.signOut() };
  if (gate.page === "update") return <UpdatePage {...actions} />;
  if (gate.page !== "app") return <GatePage gate={gate} payment={payment.notice} {...actions} />;
  // Another account gets an app of its own, started afresh.
  return (
    <SignedInApp key={gate.account.id} account={gate.account} running={running} check={check} payment={payment}>
      {children}
    </SignedInApp>
  );
}

/** The signed-in account, inside the gate. */
export function useSignedIn(): SignedIn {
  const signedIn = use(SignedInContext);
  if (signedIn === undefined) throw new Error("useSignedIn is used outside AccountGate");
  return signedIn;
}

/** Registers the app's leave step, which the gate runs before it shows a page in place of the app. */
export function useLeaveStep(step: LeaveStep): void {
  const { setLeaveStep } = useSignedIn();
  // The step closes over the open project, so the latest one is registered after every render.
  useEffect(() => setLeaveStep(step));
  useEffect(() => () => setLeaveStep(undefined), [setLeaveStep]);
}

/** Tells the gate whether a restore tab is open, so leaving for sign-out or payment asks first. */
export function useRestoreOpen(open: boolean): void {
  const { setRestoreOpen } = useSignedIn();
  useEffect(() => {
    setRestoreOpen(open);
    return () => setRestoreOpen(false);
  }, [open, setRestoreOpen]);
}
