import { useId, type ComponentProps } from "react";
import { MenuItem, MenuPopover } from "../Menu";
import { useSignedIn } from "./AccountGate";
import { checkoutAddress, portalAddress } from "./client";

/**
 * The signed-in account as a round button with the first letter of its address, which opens the
 * account's menu: the address, the plan, the way to pay or to manage it on Razorpay's page, and "Sign out".
 * `placement` is "under" in the projects page's header, and "beside" at the foot of an open
 * project's panel strip.
 */
export function AccountMenu({ placement }: Required<Pick<ComponentProps<typeof MenuPopover>, "placement">>) {
  const { account, signOut, leaveFor } = useSignedIn();
  const menuId = useId();
  const name = `Account: ${account.email}`;
  const paid = account.state === "paid";
  return (
    <>
      <button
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
        <p className="px-3 py-1.5 text-ink-muted">{paid ? "Paid plan" : "Free plan"}</p>
        <MenuItem label={paid ? "Manage plan" : "Upgrade"} onSelect={() => leaveFor(paid ? portalAddress : checkoutAddress)} />
        <MenuItem label="Sign out" onSelect={signOut} />
      </MenuPopover>
    </>
  );
}
