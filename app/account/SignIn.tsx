import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react";
import { Spinner } from "../Spinner";
import { forgetPendingSignOut, googleSignInAddress, noServer, sendCode, signInWithCode, type CodeSent, type CodeSignIn } from "./client";
import { GoogleMark } from "./GoogleMark";

// The sign-in card's two ways in (docs/designs/accounts-and-offline.md, Technical Plan, section 5):
// Google, through the server, and a code emailed to an address, typed into this page.

/**
 * How long a code works: Auth0's default (docs/designs/accounts-and-offline.md, section 5). The
 * email connection's settings in Auth0 can change it; the page cannot read them, so a change there
 * is made here too.
 */
const codeMinutes = 3;

/** How long "Send a new code" waits after each code is sent, so one press does not ask for many. */
const resendWait = 30;

/** The words for a fault in the form, by the fault, said under the field it concerns. */
const faultTexts = {
  "bad-address": "Enter your email address, such as name@example.com.",
  "bad-request": "Enter the code from the email. It is digits only.",
  "wrong-code": "That code did not work. Check it against our newest email, or send a new code.",
  "code-expired": "That code has run out. Send a new code and use the newest email.",
  "too-many-codes": "Too many codes were asked for. Wait a few minutes, then try again.",
  "provider-unreachable": "We can't reach our sign-in provider. Try again shortly.",
  "sign-in-failed": "Sign-in did not finish. Send a new code and try again.",
  "no-answer": noServer,
} as const satisfies Record<Exclude<CodeSent | CodeSignIn, "sent" | "signed-in">, string>;

type Fault = keyof typeof faultTexts;

/** A fault as said, counted, so that the same fault said again is announced again. */
interface Said {
  readonly fault: Fault;
  readonly count: number;
}

/** The form's fault, and how to say one or clear it. The server checks what is typed; the page does not repeat its checks. */
function useFault() {
  const [said, setSaid] = useState<Said | undefined>(undefined);
  const say = (fault: Fault | undefined) => setSaid((before) => (fault === undefined ? undefined : { fault, count: (before?.count ?? 0) + 1 }));
  return [said, say] as const;
}

const card = "flex w-full max-w-sm flex-col gap-4 rounded-lg border border-rule border-t-4 border-t-brand bg-paper-raised px-7 pt-6 pb-7 text-ink shadow-[0_8px_32px_rgb(31_27_22/0.10)]";
const heading = "font-display font-semibold text-2xl tracking-tight text-brand-ink";
// A field in fault stays red while it has focus, so the fault under it still has its mark.
const field =
  "h-10 w-full rounded-md border border-field bg-field-fill px-3 text-base focus:border-accent focus:shadow-[0_0_0_1px_var(--color-accent)] aria-invalid:border-mark aria-invalid:focus:shadow-[0_0_0_1px_var(--color-mark)]";
const primary = "inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-primary px-4 font-medium text-white hover:bg-primary/85 aria-disabled:cursor-progress aria-disabled:hover:bg-primary";
const quiet = "rounded text-accent underline underline-offset-2 hover:text-ink aria-disabled:cursor-not-allowed aria-disabled:text-ink-muted aria-disabled:no-underline";

/** A labelled text field with its fault under it, announced when it appears. */
function Field({
  label,
  fault,
  inputRef,
  ...input
}: {
  readonly label: string;
  readonly fault: Said | undefined;
  readonly inputRef: RefObject<HTMLInputElement | null>;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly autoComplete: string;
  readonly inputMode: "email" | "numeric";
  readonly type: "email" | "text";
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      <input
        ref={inputRef}
        id={id}
        type={input.type}
        inputMode={input.inputMode}
        autoComplete={input.autoComplete}
        spellCheck={false}
        value={input.value}
        onChange={(event) => input.onChange(event.target.value)}
        aria-invalid={fault !== undefined}
        aria-describedby={fault === undefined ? undefined : `${id}-fault`}
        className={field}
      />
      {fault !== undefined && (
        // A new element each time, since an alert whose words do not change is not read again.
        <p key={fault.count} id={`${id}-fault`} role="alert" className="text-mark">
          {faultTexts[fault.fault]}
        </p>
      )}
    </div>
  );
}

/** A form's main button: what it does, or what it is doing while it waits, when it takes no second press. */
function SubmitButton({ busy, children, busyText }: { readonly busy: boolean; readonly children: ReactNode; readonly busyText: string }) {
  return (
    <button type="submit" aria-disabled={busy} className={primary}>
      {busy ? (
        <>
          <Spinner />
          {busyText}
        </>
      ) : (
        children
      )}
    </button>
  );
}

/** The Google button, as Google's guidelines draw it: its "G" on white, a grey border, dark words. */
function GoogleButton() {
  const [going, setGoing] = useState(false);
  // A page brought back from the browser's history is not on its way anywhere.
  useEffect(() => {
    const back = (event: PageTransitionEvent) => {
      if (event.persisted) setGoing(false);
    };
    addEventListener("pageshow", back);
    return () => removeEventListener("pageshow", back);
  }, []);
  return (
    <a
      href={googleSignInAddress}
      aria-disabled={going}
      onClick={(event) => {
        if (going) return event.preventDefault();
        // A click that opens Google in another tab or window leaves this page where it is.
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        forgetPendingSignOut();
        setGoing(true);
      }}
      className="inline-flex h-10 w-full items-center justify-center rounded-md border border-[light-dark(#747775,#8e918f)] bg-[light-dark(#ffffff,#131314)] pr-3 pl-3 font-medium text-[light-dark(#1f1f1f,#e3e3e3)] hover:bg-[light-dark(#f8f8f8,#1f1f20)] aria-disabled:cursor-progress"
    >
      {going ? <Spinner /> : <GoogleMark />}
      <span className="ml-2.5">{going ? "Going to Google…" : "Continue with Google"}</span>
    </a>
  );
}

/** The first step's email form: sends a code to the address typed, then hands the address on. */
function AddressForm({ address, setAddress, inputRef, onSent }: { readonly address: string; readonly setAddress: (address: string) => void; readonly inputRef: RefObject<HTMLInputElement | null>; readonly onSent: (address: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [fault, setFault] = useFault();
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const typed = address.trim();
    setBusy(true);
    const outcome = await sendCode(typed);
    setBusy(false);
    if (outcome === "sent") return onSent(typed);
    setFault(outcome);
    inputRef.current?.focus();
  };
  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-3">
      <Field label="Email address" type="email" inputMode="email" autoComplete="email" fault={fault} inputRef={inputRef} value={address} onChange={setAddress} />
      <SubmitButton busy={busy} busyText="Sending…">
        Email me a code
      </SubmitButton>
    </form>
  );
}

/** The seconds left before "Send a new code" may be pressed, counted down once a second until none are left. */
function useWaitLeft(sentAt: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    const tick = setInterval(() => {
      setNow(Date.now());
      if (Date.now() - sentAt >= resendWait * 1000) clearInterval(tick);
    }, 1000);
    return () => clearInterval(tick);
  }, [sentAt]);
  return Math.max(0, resendWait - Math.floor((now - sentAt) / 1000));
}

/** The second step: the code sent to `sentTo`, with a new code or another address. */
function CodeForm({ sentTo, onSignedIn, onOtherAddress }: { readonly sentTo: string; readonly onSignedIn: () => Promise<void>; readonly onOtherAddress: () => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"signing-in" | "sending" | undefined>(undefined);
  const [fault, setFault] = useFault();
  const [sentAt, setSentAt] = useState(() => Date.now());
  const [sentAgain, setSentAgain] = useState(false);
  const waitLeft = useWaitLeft(sentAt);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy !== undefined) return;
    // A code pasted from the email may carry spaces.
    const typed = code.replace(/\s/g, "");
    setBusy("signing-in");
    const outcome = await signInWithCode(typed);
    if (outcome === "signed-in") await onSignedIn();
    // Still here once signed in: the server's session did not let the app in.
    setBusy(undefined);
    setFault(outcome === "signed-in" ? "sign-in-failed" : outcome);
    input.current?.focus();
  };

  const sendAgain = async () => {
    if (busy !== undefined || waitLeft > 0) return;
    setBusy("sending");
    setSentAgain(false);
    const outcome = await sendCode(sentTo);
    setBusy(undefined);
    if (outcome === "sent") {
      setSentAt(Date.now());
      setSentAgain(true);
      setFault(undefined);
      setCode("");
    } else setFault(outcome);
    input.current?.focus();
  };

  return (
    <>
      <p>
        We sent a code to <strong className="font-semibold [overflow-wrap:anywhere]">{sentTo}</strong>. It works for {codeMinutes} minutes.
      </p>
      <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-3">
        <Field label="Code" type="text" inputMode="numeric" autoComplete="one-time-code" fault={fault} inputRef={input} value={code} onChange={setCode} />
        <SubmitButton busy={busy === "signing-in"} busyText="Signing in…">
          Sign in
        </SubmitButton>
      </form>
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <button type="button" aria-disabled={busy !== undefined || waitLeft > 0} onClick={() => void sendAgain()} className={quiet}>
            {busy === "sending" ? "Sending…" : "Send a new code"}
          </button>
          <button type="button" aria-disabled={busy !== undefined} onClick={() => busy === undefined && onOtherAddress()} className={quiet}>
            Use another address
          </button>
        </div>
        {waitLeft > 0 && <p className="text-ink-muted">You can send a new code in {waitLeft === 1 ? "1 second" : `${waitLeft} seconds`}.</p>}
        <p aria-live="polite" className="text-pass">
          {sentAgain ? "We sent a new code." : ""}
        </p>
      </div>
    </>
  );
}

/**
 * The sign-in card: `title` and `children` above the two ways in, then, once a code is sent, the
 * step for that code in the same card. `onSignedIn` lets the app in once the server has set the
 * session.
 */
export function SignIn({ title, children, onSignedIn }: { readonly title: string; readonly children: ReactNode; readonly onSignedIn: () => Promise<void> }) {
  const [address, setAddress] = useState("");
  const [sentTo, setSentTo] = useState<string | undefined>(undefined);
  const addressInput = useRef<HTMLInputElement>(null);
  const returned = useRef(false);
  useEffect(() => {
    if (sentTo === undefined && returned.current) addressInput.current?.focus();
  }, [sentTo]);

  return (
    <section aria-labelledby="gate-heading" className={card}>
      {sentTo === undefined ? (
        <>
          <div className="flex flex-col gap-1.5">
            <h2 id="gate-heading" className={heading}>
              {title}
            </h2>
            {children}
          </div>
          <GoogleButton />
          <p className="flex items-center gap-3 text-ink-muted before:h-px before:flex-1 before:bg-rule after:h-px after:flex-1 after:bg-rule">or</p>
          <AddressForm address={address} setAddress={setAddress} inputRef={addressInput} onSent={setSentTo} />
        </>
      ) : (
        <>
          <h2 id="gate-heading" className={heading}>
            Check your email
          </h2>
          <CodeForm
            sentTo={sentTo}
            onSignedIn={async () => {
              forgetPendingSignOut();
              await onSignedIn();
            }}
            onOtherAddress={() => {
              returned.current = true;
              setSentTo(undefined);
            }}
          />
        </>
      )}
    </section>
  );
}
