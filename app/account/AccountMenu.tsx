import { useId, type ComponentProps, type ReactNode } from "react";
import { MenuItem, MenuPopover } from "../Menu";
import { useSignedIn } from "./AccountGate";
import { checkoutAddress, portalAddress } from "./client";

/** The account's menu, under `children`, which shows above its items: the plan, the way to pay or manage it in Stripe, and "Sign out". */
function AccountPopover({ id, placement, children }: Required<Pick<ComponentProps<typeof MenuPopover>, "id" | "placement">> & { readonly children?: ReactNode }) {
  const { account, signOut, leaveFor } = useSignedIn();
  const paid = account.state === "paid";
  return (
    <MenuPopover id={id} label={`Account: ${account.email}`} placement={placement}>
      {children}
      <p className="px-3 py-1.5 text-ink-muted">{paid ? "Paid plan" : "Free plan"}</p>
      <MenuItem label={paid ? "Manage plan" : "Upgrade"} onSelect={() => leaveFor(paid ? portalAddress : checkoutAddress)} />
      <MenuItem label="Sign out" onSelect={signOut} />
    </MenuPopover>
  );
}

/** The signed-in address, as the button that opens the account's menu: for the projects page's header. */
export function AccountMenu() {
  const { account } = useSignedIn();
  const menuId = useId();
  return (
    <>
      <button
        type="button"
        popoverTarget={menuId}
        aria-haspopup="menu"
        aria-label={`Account: ${account.email}`}
        className="max-w-64 truncate rounded-md px-2 py-1 text-ink-muted hover:bg-paper-sunk hover:text-ink"
      >
        {account.email}
      </button>
      <AccountPopover id={menuId} placement="under" />
    </>
  );
}

/**
 * A person icon that opens the account's menu, which shows the signed-in address: for the foot of
 * an open project's panel strip, where the bar above has no room for the address.
 */
export function AccountRailButton() {
  const { account } = useSignedIn();
  const menuId = useId();
  const name = `Account: ${account.email}`;
  return (
    <>
      <button
        type="button"
        popoverTarget={menuId}
        aria-haspopup="menu"
        aria-label={name}
        title={name}
        className="grid size-8 place-items-center rounded-md text-ink-muted hover:bg-paper-raised hover:text-ink"
      >
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 fill-none stroke-current stroke-[1.5]">
          <path d="M10 10a3.25 3.25 0 1 0 0-6.5 3.25 3.25 0 0 0 0 6.5z M3.75 17c.6-3.3 3.1-5 6.25-5s5.65 1.7 6.25 5" />
        </svg>
      </button>
      <AccountPopover id={menuId} placement="beside">
        {/* The menu's name holds the address for a screen reader. */}
        <p aria-hidden="true" className="max-w-72 truncate px-3 py-1.5 text-ink-muted">
          {account.email}
        </p>
      </AccountPopover>
    </>
  );
}
