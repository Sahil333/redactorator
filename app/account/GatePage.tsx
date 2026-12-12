import { Logo } from "../Logo";
import { fromSavedCopy } from "../serviceWorker";
import { checkoutAddress, forgetPendingSignOut, signInAddress } from "./client";
import type { AccountPage } from "./state";

interface GatePageProps {
  readonly gate: AccountPage;
  readonly onRetry: () => void;
  /** Leaves the page for the app, as the server's answer has it. */
  readonly onBack: () => void;
  readonly onSignOut: () => void;
}

const action = "rounded-md bg-ink px-4 py-2 text-paper hover:bg-ink/85";
const quiet = "rounded-md border border-rule px-3 py-1.5 hover:bg-paper-sunk";

const texts: Record<AccountPage["page"], { readonly heading: string; readonly text?: string }> = {
  "signed-out": { heading: "Sign in to continue", text: "Sign in with Google or with a code sent to your email. Your documents never leave this browser." },
  "sign-in-failed": { heading: "Sign-in did not finish", text: "Something went wrong on the way back from the sign-in page. Sign in again." },
  "address-unproven": {
    heading: "We could not confirm your address",
    text: "Confirm your email address with the service you signed in with, or sign in with a code sent to your email.",
  },
  "payment-unavailable": { heading: "We can't reach our payment provider", text: "Nothing was charged. Try again shortly." },
  lapsed: { heading: "Your plan has lapsed", text: "Your paid time and the 7 days after it have ended, so your projects are locked until the plan is paid." },
  offline: { heading: "Connect to the internet to continue" },
  "server-unreachable": { heading: "We can't reach our server", text: "The fault is on our side; try again shortly." },
  "record-ended": { heading: "Connect and sign in to continue" },
  update: { heading: "Updating to the latest version" },
};

/** What the update page says: a saved copy waits for the worker to fetch the new release; any other copy gets it by reloading. */
const updateText = () => (fromSavedCopy() ? "The page reloads by itself once the new version is ready." : "Reload the page to get the new version.");

/** The pages of a browser with no session, whose fix is to sign in. */
const signedOutPages: ReadonlySet<AccountPage["page"]> = new Set(["signed-out", "sign-in-failed", "address-unproven"]);

/** The page's one action that fixes what it says: sign in, pay, go back to the app, or try the server again. */
function FixAction({ gate, onRetry, onBack }: Pick<GatePageProps, "gate" | "onRetry" | "onBack">) {
  if (signedOutPages.has(gate.page))
    return (
      <a href={signInAddress} onClick={forgetPendingSignOut} className={action}>
        Sign in
      </a>
    );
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
    <button type="button" onClick={gate.page === "payment-unavailable" ? onBack : onRetry} className={action}>
      {gate.page === "payment-unavailable" ? "Back to the app" : "Try again"}
    </button>
  );
}

/** What the gate shows in place of the app: why, the code, the one action that fixes it, and "Sign out" where someone may be signed in. */
export function GatePage({ gate, onRetry, onBack, onSignOut }: GatePageProps) {
  const { heading, text = gate.page === "update" ? updateText() : undefined } = texts[gate.page];
  const signedIn = !signedOutPages.has(gate.page);
  return (
    <div className="grid h-full grid-cols-1 grid-rows-[auto_minmax(0,1fr)]">
      <header className="flex items-center border-b border-rule bg-paper-raised px-4 py-2.5">
        <Logo />
      </header>
      <main className="flex items-start justify-center overflow-auto px-4 py-16">
        <section aria-labelledby="gate-heading" className="flex w-full max-w-md flex-col gap-3 rounded-md border border-rule bg-paper-raised px-6 py-5 text-ink">
          <h2 id="gate-heading" className="font-semibold text-lg">
            {heading}
          </h2>
          {text !== undefined && <p>{text}</p>}
          {gate.page === "lapsed" && <p className="text-ink-muted">Signed in as {gate.email}</p>}
          <p className="text-ink-muted">Code: {gate.page}</p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <FixAction gate={gate} onRetry={onRetry} onBack={onBack} />
            {signedIn && (
              <button type="button" onClick={onSignOut} className={quiet}>
                Sign out
              </button>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
