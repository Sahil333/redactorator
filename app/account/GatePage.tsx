import { ScreenFrame } from "../ScreenFrame";
import { fromSavedCopy } from "../serviceWorker";
import { checkoutAddress, type CheckIn } from "./client";
import type { PaymentNotice } from "./paymentReturn";
import { SignIn } from "./SignIn";
import type { AccountPage, SignInRefusal } from "./state";

interface GatePageProps {
  readonly gate: AccountPage;
  /** What the app says of the way back from Razorpay, which the pay page shows in its card. */
  readonly payment?: PaymentNotice | undefined;
  /** Checks in again; done once the server has answered. */
  readonly onRetry: () => Promise<CheckIn>;
  /** Leaves the page for the app, as the server's answer has it. */
  readonly onBack: () => void;
  readonly onSignOut: () => void;
}

const action = "rounded-md bg-primary px-4 py-2 text-white hover:bg-primary/85";
const quiet = "rounded-md border border-rule px-3 py-1.5 hover:bg-paper-sunk";

/** What is said of a sign-in with Google that failed, on its page and in a visitor's dialog. */
export const failedSignIns: Record<SignInRefusal, { readonly heading: string; readonly text: string }> = {
  "sign-in-failed": { heading: "Sign-in did not finish", text: "Something went wrong on the way back from the sign-in page. Sign in again." },
  "address-unproven": {
    heading: "We could not confirm your address",
    text: "Confirm your email address with the service you signed in with, or sign in with a code sent to your email.",
  },
};

const texts: Record<AccountPage["page"], { readonly heading: string; readonly text?: string }> = {
  ...failedSignIns,
  "signed-out": { heading: "Sign in", text: "New here? Signing in makes your account." },
  "payment-unavailable": { heading: "We can't reach our payment provider", text: "Nothing was charged. Try again shortly." },
  lapsed: { heading: "Your plan has lapsed", text: "Your paid time and the 7 days after it have ended, so your projects are locked until the plan is paid." },
  offline: { heading: "Connect to the internet to continue" },
  "server-unreachable": { heading: "We can't reach our server", text: "The fault is on our side; try again shortly." },
  "record-ended": { heading: "Connect and sign in to continue" },
  update: { heading: "Updating to the latest version" },
};

const updateText = () => (fromSavedCopy() ? "The page reloads by itself once the new version is ready." : "Reload the page to get the new version.");

/** The pages of a browser with no session, whose fix is to sign in. */
const signedOutPages: ReadonlySet<AccountPage["page"]> = new Set(["signed-out", "sign-in-failed", "address-unproven"]);

/** The page's one action that fixes what it says: pay, go back to the app, or try the server again. */
function FixAction({ gate, onRetry, onBack }: Pick<GatePageProps, "gate" | "onRetry" | "onBack">) {
  if (gate.page === "update")
    return fromSavedCopy() ? null : (
      <button type="button" onClick={() => location.reload()} className={action}>
        Reload
      </button>
    );
  if (gate.page === "lapsed")
    return (
      <a href={checkoutAddress} className={action}>
        Pay for the plan
      </a>
    );
  return (
    <button type="button" onClick={gate.page === "payment-unavailable" ? onBack : () => void onRetry()} className={action}>
      {gate.page === "payment-unavailable" ? "Back to the app" : "Try again"}
    </button>
  );
}

/**
 * What the gate shows in place of the app: the sign-in card for a browser with no session, with a
 * refused sign-in's reason and code above its two ways in; otherwise why, the code, the one action
 * that fixes it, and "Sign out". The pay page also says, under its own text, what happened on the
 * way back from Razorpay, announced as a sign-in fault is on its card, and in what one pays.
 */
export function GatePage({ gate, payment, onRetry, onBack, onSignOut }: GatePageProps) {
  const { heading, text = gate.page === "update" ? updateText() : undefined } = texts[gate.page];
  if (signedOutPages.has(gate.page))
    return (
      <ScreenFrame>
        <main className="flex items-start justify-center overflow-auto px-4 py-16 sm:py-24">
          <SignIn title={heading} onSignedIn={onRetry}>
            <p className={gate.page === "signed-out" ? "text-ink-muted" : undefined}>{text}</p>
            {gate.page !== "signed-out" && <p className="text-ink-muted">Code: {gate.page}</p>}
          </SignIn>
        </main>
      </ScreenFrame>
    );
  return (
    <ScreenFrame>
      <main className="flex items-start justify-center overflow-auto px-4 py-16">
        <section aria-labelledby="gate-heading" className="flex w-full max-w-md flex-col gap-3 rounded-md border border-rule bg-paper-raised px-6 py-5 text-ink">
          <h2 id="gate-heading" className="font-semibold text-lg">
            {heading}
          </h2>
          {text !== undefined && <p>{text}</p>}
          {/* A payment that went through is said in the app; an account lapsed since has nothing more to hear of it. */}
          {gate.page === "lapsed" && payment !== undefined && payment.kind !== "paid" && (
            <p role={payment.kind === "failed" ? "alert" : "status"} className={payment.kind === "failed" ? "text-mark" : undefined}>
              {payment.text}
            </p>
          )}
          {gate.page === "lapsed" && <p className="text-ink-muted">Signed in as {gate.email}</p>}
          <p className="text-ink-muted">Code: {gate.page}</p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <FixAction gate={gate} onRetry={onRetry} onBack={onBack} />
            <button type="button" onClick={onSignOut} className={quiet}>
              Sign out
            </button>
          </div>
        </section>
      </main>
    </ScreenFrame>
  );
}
