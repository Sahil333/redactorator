import { useEffect, useRef } from "react";

/** A ref for an element that is brought into view, as little as it takes, each time `wanted` turns true, such as a row selected from the page. */
export function useKeptInView<T extends HTMLElement>(wanted: boolean) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (wanted) ref.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [wanted]);
  return ref;
}
