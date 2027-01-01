import { useId, type ComponentProps } from "react";
import { MenuPopover } from "../Menu";
import { ThemeChoice } from "../ThemeChoice";
import { useSignedIn } from "./AccountGate";

/** Where an account has its round button, a visitor's "Sign in", and beside it, or under it in the narrow strip, a menu with the theme. */
export function VisitorMenu({ placement }: Required<Pick<ComponentProps<typeof MenuPopover>, "placement">>) {
  const { openSignIn } = useSignedIn();
  const menuId = useId();
  const isStrip = placement === "beside";
  return (
    <div className={`flex items-center ${isStrip ? "flex-col gap-1" : "gap-2"}`}>
      <button
        type="button"
        onClick={() => openSignIn("header")}
        className={`rounded-md bg-primary font-medium text-white hover:bg-primary/85 ${isStrip ? "w-9 py-1 text-center text-xs leading-tight" : "px-3.5 py-1.5"}`}
      >
        Sign in
      </button>
      <button type="button" popoverTarget={menuId} aria-haspopup="menu" aria-label="Menu" title="Menu" className="grid size-8 place-items-center rounded-md text-ink-muted hover:bg-paper-sunk hover:text-ink">
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 fill-none stroke-current stroke-[1.5] [stroke-linecap:round]">
          <path d="M3.5 6h13 M3.5 10h13 M3.5 14h13" />
        </svg>
      </button>
      <MenuPopover id={menuId} label="Menu" placement={placement}>
        <div className="w-64">
          <ThemeChoice />
        </div>
      </MenuPopover>
    </div>
  );
}
