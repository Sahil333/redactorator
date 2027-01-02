import { use, useId, useRef, useState, type ComponentProps } from "react";
import { MenuItem, MenuPopover } from "../Menu";
import { ThemeChoice } from "../ThemeChoice";
import { TourStart } from "../Tour";
import { useSignedIn } from "./AccountGate";
import { checkoutAddress, paymentShown } from "./client";
import { PlanDialog } from "./PlanDialog";
import type { RunningAccount } from "./state";
import { UsageSwitch } from "./UsageSwitch";
import { VisitorMenu } from "./VisitorMenu";

const icons = {
  plan: "M3 5h14v10H3z M3 8.5h14",
  signOut: "M8 4H4v12h4 M12 6l4 4-4 4 M16 10H8",
  tour: "M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M12.6 7.4l-1.6 3.6-3.6 1.6 1.6-3.6z",
  hide: "M5 5l10 10 M15 5 5 15",
} as const;

/** The tour's button, outlined across the menu, and beside it the cross that hides it for good (docs/designs/walkthrough.md, section 6). */
function TourItems({ onStart, onHide }: { readonly onStart: () => void; readonly onHide: () => void }) {
  return (
    <div className="flex items-center gap-1 px-1.5 pb-2">
      <button
        type="button"
        role="menuitem"
        onClick={onStart}
        className="flex h-9 flex-1 items-center justify-center gap-2 rounded-md border border-brand-ink font-semibold text-brand-ink hover:bg-paper-sunk focus:bg-paper-sunk"
      >
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 fill-none stroke-current stroke-[1.5] [stroke-linejoin:round]">
          <path d={icons.tour} />
        </svg>
        Take the tour
      </button>
      <button
        type="button"
        role="menuitem"
        aria-label="Hide the tour button"
        title="Hide the tour button"
        onClick={onHide}
        className="grid size-8 shrink-0 place-items-center rounded-full text-ink-muted hover:bg-paper-sunk hover:text-ink focus:bg-paper-sunk"
      >
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-3.5 fill-none stroke-current stroke-[1.8] [stroke-linecap:round]">
          <path d={icons.hide} />
        </svg>
      </button>
    </div>
  );
}

type Placed = Required<Pick<ComponentProps<typeof MenuPopover>, "placement">>;

/** The signed-in account's button and menu, or a visitor's. */
export function AccountMenu({ placement }: Placed) {
  const { user } = useSignedIn();
  return user.state === "visitor" ? <VisitorMenu placement={placement} /> : <RoundMenu account={user} placement={placement} />;
}

/**
 * The signed-in account as a round button with the first letter of its address, which opens the
 * account's menu: a header with the letter, the address and the plan; the tour's button, until it
 * is hidden for good; the theme; the switch for usage data; then the way to pay or "Manage plan", which opens "Your plan", and "Sign
 * out". A build that hides payment leaves a paid account's plan and "Manage plan" out. `placement`
 * is "under" in the projects page's header, and "beside" at the foot of an open project's panel
 * strip. Closing "Your plan" gives focus back to the button.
 */
function RoundMenu({ account, placement }: { readonly account: RunningAccount } & Placed) {
  const { signOut, leaveFor, setTour } = useSignedIn();
  const startTour = use(TourStart);
  const menuId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const name = `Account: ${account.email}`;
  // The first character, whole even outside the Basic Multilingual Plane.
  const initial = [...account.email][0]?.toUpperCase();
  const planShown = paymentShown || account.state !== "paid";
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        popoverTarget={menuId}
        aria-haspopup="menu"
        aria-label={name}
        title={name}
        className="grid size-8 place-items-center rounded-full bg-accent font-semibold text-paper-raised hover:bg-accent/85"
      >
        {initial}
      </button>
      <MenuPopover id={menuId} label={name} placement={placement}>
        <div className="flex w-72 items-center gap-3 px-2.5 pt-2 pb-3">
          <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-accent font-semibold text-lg text-paper-raised">
            {initial}
          </span>
          <span className="flex min-w-0 flex-col items-start gap-1">
            {/* The menu's name holds the address for a screen reader. */}
            <span aria-hidden="true" className="max-w-full truncate font-semibold">
              {account.email}
            </span>
            {planShown && <span className="rounded-full bg-pass-wash px-2 py-0.5 text-xs text-pass">{account.state === "paid" ? "Paid plan" : "Free plan"}</span>}
          </span>
        </div>
        {account.tour !== "hidden" && startTour !== undefined && <TourItems onStart={startTour} onHide={() => setTour("hidden")} />}
        <hr className="mx-1 mb-1 border-rule" />
        <ThemeChoice />
        <hr className="mx-1 mb-1 border-rule" />
        <UsageSwitch />
        {planShown &&
          (account.state === "paid" ? (
            <MenuItem label="Manage plan" icon={icons.plan} onSelect={() => setPlanOpen(true)} />
          ) : (
            <MenuItem label="Upgrade" icon={icons.plan} onSelect={() => leaveFor(checkoutAddress)} />
          ))}
        <MenuItem label="Sign out" icon={icons.signOut} onSelect={signOut} />
      </MenuPopover>
      {planOpen && account.state === "paid" ? (
        <PlanDialog
          account={account}
          onClose={() => {
            setPlanOpen(false);
            buttonRef.current?.focus();
          }}
        />
      ) : null}
    </>
  );
}
