import { useId, useState, type ComponentProps } from "react";
import { MenuPopover, MenuSwitch } from "../Menu";
import { ThemeChoice } from "../ThemeChoice";
import { useSignedIn } from "./AccountGate";
import { countsOn, setCountsOn } from "./steps";

/** An arrow into a door: the account menu's "Sign out", the other way round. */
const signInIcon = "M12 4h4v12h-4 M9 6l4 4-4 4 M13 10H4";

/** Whether the step counts are sent, which a visitor may turn off. */
function CountsSwitch() {
  const [on, setOn] = useState(countsOn);
  const turn = (to: boolean) => {
    setCountsOn(to);
    setOn(to);
  };
  return <MenuSwitch label="Send usage counts" icon={<CountsIcon />} on={on} onSwitch={turn} />;
}

/** Three bars. */
const CountsIcon = () => (
  <svg viewBox="0 0 20 20" className="size-4 fill-none stroke-current stroke-[1.5] [stroke-linecap:round]">
    <path d="M4.5 16v-4 M10 16V8 M15.5 16V4" />
  </svg>
);

/**
 * Where an account has its round button, a visitor's "Sign in", and beside it a menu with the theme
 * and the switch for the step counts.
 * In the narrow strip of an open project the button is round with an icon, and the menu under it.
 */
export function VisitorMenu({ placement }: Required<Pick<ComponentProps<typeof MenuPopover>, "placement">>) {
  const { openSignIn } = useSignedIn();
  const menuId = useId();
  const isStrip = placement === "beside";
  return (
    <div className={`flex items-center ${isStrip ? "flex-col gap-1" : "gap-2"}`}>
      <button
        type="button"
        onClick={() => openSignIn("header")}
        {...(isStrip && { "aria-label": "Sign in", title: "Sign in" })}
        className={`bg-primary font-medium text-white hover:bg-primary/85 ${isStrip ? "grid size-8 place-items-center rounded-full" : "rounded-md px-3.5 py-1.5"}`}
      >
        {isStrip ? (
          <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 fill-none stroke-current stroke-[1.5] [stroke-linecap:round] [stroke-linejoin:round]">
            <path d={signInIcon} />
          </svg>
        ) : (
          "Sign in"
        )}
      </button>
      <button type="button" popoverTarget={menuId} aria-haspopup="menu" aria-label="Menu" title="Menu" className="grid size-8 place-items-center rounded-md text-ink-muted hover:bg-paper-sunk hover:text-ink">
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 fill-none stroke-current stroke-[1.5] [stroke-linecap:round]">
          <path d="M3.5 6h13 M3.5 10h13 M3.5 14h13" />
        </svg>
      </button>
      <MenuPopover id={menuId} label="Menu" placement={placement}>
        <div className="w-64">
          <ThemeChoice />
          <hr className="mx-1 mb-1 border-rule" />
          <CountsSwitch />
        </div>
      </MenuPopover>
    </div>
  );
}
