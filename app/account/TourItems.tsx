import { use } from "react";
import { TourStart } from "../Tour";
import { useSignedIn } from "./AccountGate";

const icons = {
  tour: "M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M12.6 7.4l-1.6 3.6-3.6 1.6 1.6-3.6z",
  hide: "M5 5l10 10 M15 5 5 15",
} as const;

/** The tour's button in a user's menu, outlined across it, and beside it the cross that hides both for good (docs/designs/walkthrough.md, section 6); nothing once it has. */
export function TourItems() {
  const { user, setTour } = useSignedIn();
  const startTour = use(TourStart);
  if (user.tour === "hidden" || startTour === undefined) return null;
  return (
    <div className="flex items-center gap-1 px-1.5 pb-2">
      <button
        type="button"
        role="menuitem"
        onClick={startTour}
        className="flex h-9 flex-1 items-center justify-center gap-2 rounded-md border border-brand-ink font-semibold text-brand-ink hover:bg-paper-sunk focus:bg-paper-sunk"
      >
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 fill-none stroke-current stroke-[1.5] [stroke-linejoin:round]">
          <path d={icons.tour} />
        </svg>
        Take the tour
      </button>
      <button
        type="button"
        role="menuitem"
        aria-label="Hide the tour button"
        title="Hide the tour button"
        onClick={() => setTour("hidden")}
        className="grid size-8 shrink-0 place-items-center rounded-full text-ink-muted hover:bg-paper-sunk hover:text-ink focus:bg-paper-sunk"
      >
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-3.5 fill-none stroke-current stroke-[1.8] [stroke-linecap:round]">
          <path d={icons.hide} />
        </svg>
      </button>
    </div>
  );
}
