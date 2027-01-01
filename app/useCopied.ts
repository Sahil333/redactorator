import { useEffect, useState } from "react";

const COPIED_SHOWS_FOR = 2000;

/**
 * "Copied" on a copy button, for two seconds after each copy. `count` counts the copies, so each is
 * said again and shown for its own two seconds; it is 0 while none shows. A copy that failed puts
 * away the "Copied" of an earlier one.
 */
export function useCopied() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (count === 0) return;
    const timer = setTimeout(() => setCount(0), COPIED_SHOWS_FOR);
    return () => clearTimeout(timer);
  }, [count]);
  return { count, ended: (copied: boolean) => setCount((before) => (copied ? before + 1 : 0)) };
}
