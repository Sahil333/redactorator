import { useEffect, useEffectEvent } from "react";

/** Hears every key pressed in the window, with the latest `onKey`. */
export function useWindowKeyDown(onKey: (event: KeyboardEvent) => void) {
  const heard = useEffectEvent(onKey);
  useEffect(() => {
    const listener = (event: KeyboardEvent) => heard(event);
    addEventListener("keydown", listener);
    return () => removeEventListener("keydown", listener);
  }, []);
}
