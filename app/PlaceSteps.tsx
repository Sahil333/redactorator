// Stepping through places: which comes next, and the up and down arrows of the search bar and of new marks.

/** The place a step of `by` from `at` goes to among `count`, round from either end; the first step goes to the first place, or back to the last. */
export const stepFrom = (at: number | undefined, by: number, count: number) => (at === undefined ? (by > 0 ? 0 : count - 1) : (at + by + count) % count);

export const stepArrows = {
  previous: { label: "Previous", path: "m6 12 4-4 4 4", by: -1 },
  next: { label: "Next", path: "m6 8 4 4 4-4", by: 1 },
} as const;

export function StepArrow({ path }: { readonly path: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="size-3.5 fill-none stroke-current stroke-[1.75] [stroke-linecap:round] [stroke-linejoin:round]">
      <path d={path} />
    </svg>
  );
}
