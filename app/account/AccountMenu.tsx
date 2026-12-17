import { useId, useRef, useState, type ComponentProps } from "react";
import { MenuItem, MenuPopover } from "../Menu";
import { useSignedIn } from "./AccountGate";
import { checkoutAddress, paymentShown } from "./client";
import { PlanDialog } from "./PlanDialog";

/**
 * The signed-in account as a round button with the first letter of its address, which opens the
 * account's menu: the address, the plan, the way to pay or "Manage plan", which opens "Your plan",
 * and "Sign out". A build that hides payment leaves a paid account's plan and "Manage plan" out.
 * `placement` is "under" in the projects page's header, and "beside" at the foot of an open
 * project's panel strip. Closing "Your plan" gives focus back to the button.
 */
export function AccountMenu({ placement }: Required<Pick<ComponentProps<typeof MenuPopover>, "placement">>) {
  const { account, signOut, leaveFor } = useSignedIn();
  const menuId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const name = `Account: ${account.email}`;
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
        {/* The first character, whole even outside the Basic Multilingual Plane. */}
        {[...account.email][0]?.toUpperCase()}
      </button>
      <MenuPopover id={menuId} label={name} placement={placement}>
        {/* The menu's name holds the address for a screen reader. */}
        <p aria-hidden="true" className="max-w-72 truncate px-3 py-1.5 text-ink-muted">
          {account.email}
        </p>
        {paymentShown || account.state !== "paid" ? (
          <>
            <p className="px-3 py-1.5 text-ink-muted">{account.state === "paid" ? "Paid plan" : "Free plan"}</p>
            {account.state === "paid" ? <MenuItem label="Manage plan" onSelect={() => setPlanOpen(true)} /> : <MenuItem label="Upgrade" onSelect={() => leaveFor(checkoutAddress)} />}
          </>
        ) : null}
        <MenuItem label="Sign out" onSelect={signOut} />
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
