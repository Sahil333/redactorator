import { createContext, use, useCallback, useEffect, useEffectEvent, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { AskDialog } from "../AskDialog";
import { occurrenceOf, type Message } from "../Notifications";
import { fromSavedCopy, loadNewVersion, lookForNewVersion, registerWorker, useNewVersionReady } from "../serviceWorker";
import { checkoutAddress, googleSignInAddress } from "./client";
import { lastDayPaid } from "./dates";
import { GatePage } from "./GatePage";
import { MovePage } from "./MovePage";
import { paymentMessage, usePaymentReturn } from "./paymentReturn";
import { SignInDialog } from "./SignInDialog";
import type { RunningAccount, SignInRefusal, User } from "./state";
import { countStep } from "./steps";
import { takeVisitorsTour } from "./tourKept";
import { useAccount, type LeaveStep } from "./useAccount";
import { useVisitorProjects } from "./useVisitorProjects";

interface SignedIn {
  /** Whom the app runs for: an account, or a visitor, for whom signing out and paying do nothing. */
  readonly user: User;
  /** Opens the dialog a visitor signs in from. */
  readonly openSignIn: () => void;
  /** Whether that dialog shows, which the tour's offer waits for. */
  readonly signInShown: boolean;
  /** The user's allowance of documents, which the engine draws on, and what the tour adds with no claim. */
  readonly allowance: ReturnType<typeof useAccount>["allowance"];
  /** Records the user's answer to the tour's offer, or that they hid the tour button. */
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
  readonly checkIn: () => Promise<unknown>;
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

type Running = Omit<ReturnType<typeof useAccount>, "gate" | "backToApp">;

/** The notice after "Cancel plan" (docs/designs/payments-razorpay.md, S34), naming the last day paid from the record the check-in brought; each cancel a new one. */
function cancelledMessage(user: User, cancel: object | undefined, onDismiss: () => void): readonly Message[] {
  if (cancel === undefined || user.state !== "paid") return [];
  return [{ id: occurrenceOf(cancel), tone: "info", text: `Your plan is cancelled. It is paid until the end of ${lastDayPaid(user.paidUntil)}.`, staysOnOpening: true, onDismiss }];
}

/** Chrome may bring back the page as a visitor left it for Google, with the closed project drawn and not answering: it loads again. */
function useReloadOnceBroughtBack(isVisitor: boolean) {
  useEffect(() => {
    if (!isVisitor) return;
    const back = (event: PageTransitionEvent) => {
      if (event.persisted) location.reload();
    };
    addEventListener("pageshow", back);
    return () => removeEventListener("pageshow", back);
  }, [isVisitor]);
}

/**
 * The app for one user, and what lives only while it shows: whether a restore tab is open, the
 * question asked before leaving one, a visitor's sign-in dialog, and the notice of a cancel. A page
 * in its place drops them. The service worker is registered here, and only for an account, so a
 * visitor who never signs in gets none.
 */
function RunningApp({ user, refusal, running, payment, children }: {
  readonly user: User;
  readonly refusal: SignInRefusal | undefined;
  readonly running: Running;
  readonly payment: ReturnType<typeof usePaymentReturn>;
  readonly children: ReactNode;
}) {
  const { allowance, check, leaveFor, leaveForUpdate, saveForSignIn, forgetRefusal, signOut, setLeaveStep, setTour } = running;
  const isVisitor = user.state === "visitor";
  useEffect(() => {
    if (isVisitor) countStep("visitor-opened");
    else registerWorker();
  }, [isVisitor]);
  useReloadOnceBroughtBack(isVisitor);
  // The cancel whose notice shows, until it is dismissed.
  const [cancel, setCancel] = useState<object | undefined>(undefined);
  const restoreOpen = useRef(false);
  // Takes the person's answer on leaving a restore's results behind, while they are asked.
  const [asking, setAsking] = useState<((leave: boolean) => void) | undefined>(undefined);
  const [signInOpen, setSignInOpen] = useState(false);
  const signInShown = isVisitor && (signInOpen || refusal !== undefined);
  const closeSignIn = () => {
    setSignInOpen(false);
    forgetRefusal();
  };
  const setRestoreOpen = useCallback((open: boolean) => {
    restoreOpen.current = open;
  }, []);
  /** Whether the app may be left, asked only when a restore's results would be lost. */
  const mayLeave = () => (restoreOpen.current ? new Promise<boolean>((answer) => setAsking(() => answer)) : Promise.resolve(true));
  const afterAsking = (go: () => Promise<unknown>) =>
    void mayLeave().then((may) => {
      if (may) void go();
    });
  const goTo = (address: string) => afterAsking(() => leaveFor(address));
  /** What a dialog's step came to; one that failed for an unsaved project closes the dialog, so the project's message shows. */
  const closingUnlessDone = async (step: Promise<boolean>) => {
    const done = await step;
    if (!done) closeSignIn();
    return done;
  };
  const signedIn: SignedIn = {
    user,
    openSignIn: () => setSignInOpen(true),
    signInShown,
    allowance,
    setTour,
    signOut: () => afterAsking(signOut),
    leaveFor: goTo,
    loadNewVersion: () => afterAsking(leaveForUpdate),
    setLeaveStep,
    setRestoreOpen,
    checkIn: check,
    sayCancelled: () => setCancel({}),
    paymentMessages: [
      ...(payment.notice === undefined ? [] : [paymentMessage(payment.notice, { onTryAgain: () => goTo(checkoutAddress), onDismiss: payment.dismiss })]),
      ...cancelledMessage(user, cancel, () => setCancel(undefined)),
    ],
  };
  return (
    <SignedInContext value={signedIn}>
      {children}
      {signInShown && (
        <SignInDialog
          refusal={signInOpen ? undefined : refusal}
          onReady={async () => (await mayLeave()) && closingUnlessDone(saveForSignIn())}
          onGoogle={() => closingUnlessDone(leaveFor(googleSignInAddress))}
          onSignedIn={async () => {
            const answer = await check();
            // Still here with an account: the project could not be closed, and says so.
            if (typeof answer === "object") closeSignIn();
            return answer;
          }}
          onClose={closeSignIn}
        />
      )}
      {asking !== undefined && (
        <LeaveRestoreDialog
          onLeave={() => {
            setAsking(undefined);
            asking(true);
          }}
          onCancel={() => {
            setAsking(undefined);
            asking(false);
          }}
        />
      )}
    </SignedInContext>
  );
}

/**
 * An account's app, once the person has said what becomes of the projects a visitor made in this
 * browser, if there are any. As it opens the account gets the visitor's answer to the tour's offer, if it
 * has given none itself, and the answer is forgotten; it waits while the server has not said where the account is.
 */
function AfterMove({ account, onSignOut, setTour, children }: { readonly account: RunningAccount; readonly onSignOut: () => void; readonly setTour: Running["setTour"]; readonly children: ReactNode }) {
  const { question, give } = useVisitorProjects(account.id);
  const passOn = useEffectEvent(() => {
    const answer = takeVisitorsTour();
    if (answer !== undefined && account.tour === "new") setTour(answer);
  });
  const opens = question === "over" && account.tour !== undefined;
  useEffect(() => {
    if (opens) passOn();
  }, [opens]);
  if (question === undefined) return null;
  if (question === "over") return children;
  return <MovePage question={question} email={account.email} onAnswer={(answer) => void give(answer, question.projects)} onSignOut={onSignOut} />;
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
 * Runs before the app: it shows the app only for an account that may use it, or for a visitor in a
 * browser where nobody has signed in, and otherwise the page for the account's state. An account is first
 * asked about a visitor's projects. No store is opened until it lets the app in.
 */
export function AccountGate({ children }: { readonly children: ReactNode }) {
  const { gate, backToApp, ...running } = useAccount();
  const payment = usePaymentReturn(gate, running.check);
  if (gate === undefined) return null;
  const actions = { onRetry: running.check, onBack: () => void backToApp(), onSignOut: () => void running.signOut() };
  if (gate.page === "update") return <UpdatePage {...actions} />;
  if (gate.page !== "app") return <GatePage gate={gate} payment={payment.notice} {...actions} />;
  // Each user gets an app of their own, started afresh.
  return (
    <RunningApp key={gate.user.id} user={gate.user} refusal={gate.refusal} running={running} payment={payment}>
      {gate.user.state === "visitor" ? (
        children
      ) : (
        <AfterMove account={gate.user} onSignOut={actions.onSignOut} setTour={running.setTour}>
          {children}
        </AfterMove>
      )}
    </RunningApp>
  );
}

/** Whom the app runs for, and what the gate does for them, inside the gate. */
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
