import { useState } from "react";
import { MenuSwitch } from "../Menu";
import { countsOn, setCountsOn } from "./steps";

/** Three bars. */
const usageIcon = (
  <svg viewBox="0 0 20 20" className="size-4 fill-none stroke-current stroke-[1.5] [stroke-linecap:round]">
    <path d="M4.5 16v-4 M10 16V8 M15.5 16V4" />
  </svg>
);

/** The switch, in a visitor's menu and an account's, for all tracking inside the app (docs/designs/try-before-sign-in.md, section 6): one choice per browser. */
export function UsageSwitch() {
  const [on, setOn] = useState(countsOn);
  const turn = (to: boolean) => {
    setCountsOn(to);
    setOn(to);
  };
  return <MenuSwitch label="Allow anonymous usage data" icon={usageIcon} on={on} onSwitch={turn} />;
}
