import { createContext, use, useEffect, type ReactNode } from "react";
import type { AllowancePort } from "../../engine/host-browser/createBrowserEngine";
import { GatePage } from "./GatePage";
import type { RunningAccount } from "./state";
import { useAccount, type LeaveStep } from "./useAccount";

interface SignedIn {
  readonly account: RunningAccount;
  /** The account's allowance of documents, which the engine draws on. */
  readonly allowance: AllowancePort;
  readonly signOut: () => Promise<void>;
  readonly setLeaveStep: (step: LeaveStep | undefined) => void;
}

const SignedInContext = createContext<SignedIn | undefined>(undefined);

/**
 * Runs before the app: it shows the app only for an account that may use it, and otherwise the
 * page for the account's state. No store is opened until it lets the app in.
 */
export function AccountGate({ children }: { readonly children: ReactNode }) {
  const { gate, check, signOut, setLeaveStep, allowance } = useAccount();
  if (gate === undefined) return null;
  if (gate.page !== "app") return <GatePage gate={gate} onRetry={() => void check()} onSignOut={() => void signOut()} />;
  // Another account gets an app of its own, started afresh.
  return (
    <SignedInContext key={gate.account.id} value={{ account: gate.account, allowance, signOut, setLeaveStep }}>
      {children}
    </SignedInContext>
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
