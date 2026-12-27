// The text of the row whose edge is moving, as it would read if let go now
// (docs/designs/phased-workbench.md, section 5). It changes with each letter a drag passes, so it
// is kept beside React's state: only that row's name is drawn again.
import { createContext, use, useSyncExternalStore } from "react";

interface Moving {
  readonly row: string;
  readonly text: string;
}

export interface LiveEdge {
  readonly get: () => Moving | undefined;
  readonly set: (moving: Moving | undefined) => void;
  readonly subscribe: (listener: () => void) => () => void;
}

export function createLiveEdge(): LiveEdge {
  let now: Moving | undefined;
  const listeners = new Set<() => void>();
  return {
    get: () => now,
    set(moving) {
      if (moving?.row === now?.row && moving?.text === now?.text) return;
      now = moving;
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export const LiveEdgeContext = createContext(createLiveEdge());

/** What the row `row` reads as while one of its edges moves; undefined while none does. */
export function useLiveText(row: string): string | undefined {
  const live = use(LiveEdgeContext);
  return useSyncExternalStore(live.subscribe, () => {
    const moving = live.get();
    return moving?.row === row ? moving.text : undefined;
  });
}
